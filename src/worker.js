import { getConfig } from "./config.js";
import {
  decryptJson,
  encryptJson,
  hmacHex,
  randomToken,
  sha256Hex,
  timingSafeEqual,
} from "./crypto.js";
import { createHevyClient, HevyError } from "./hevy.js";
import { buildAnalysis } from "./mapper.js";
import { storeFromEnv } from "./store.js";

const SESSION_COOKIE = "plateau_session";
const OAUTH_COOKIE = "plateau_oauth";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

function securityHeaders() {
  return {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  };
}

function json(body, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    ...securityHeaders(),
  });
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.set(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function htmlError(title, message, status = 400) {
  const escape = (value) => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body><main><h1>${escape(title)}</h1><p>${escape(message)}</p><p><a href="/">Return to Plateau Autopsy</a></p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...securityHeaders() } },
  );
}

function cookieValue(request, name) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function setCookie(name, value, { maxAge, path = "/" } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function clearCookie(name, path = "/") {
  return `${name}=; Path=${path}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function redirect(location, cookies = []) {
  const headers = new Headers({ location, ...securityHeaders() });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

async function rateLimit(store, config, request, action, limit, now) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const hour = Math.floor(now / 3_600_000);
  const digest = await hmacHex(config.sessionPepper, `${action}:${ip}:${hour}`);
  const count = await store.incrementRateLimit(`${action}:${digest}`, (hour + 2) * 3_600_000);
  return count <= limit;
}

async function requireSession(store, config, request, now) {
  const raw = cookieValue(request, SESSION_COOKIE);
  if (!raw) return null;
  const sessionHash = await hmacHex(config.sessionPepper, `session:${raw}`);
  const record = await store.getSession(sessionHash, now);
  return record ? { raw, sessionHash, ...record } : null;
}

const ASSET_CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

async function serveAssets(request, env) {
  if (!env?.ASSETS) return json({ error: "not_found" }, 404);
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  const url = new URL(request.url);
  const extension = url.pathname.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase();
  const contentType = extension ? ASSET_CONTENT_TYPES[extension] : null;
  // Static Assets can omit Content-Type for some uploaded files. With nosniff,
  // Chrome then refuses CSS and module scripts, leaving raw HTML. The file
  // extension is authoritative for our own static asset paths.
  if (contentType) headers.set("content-type", contentType);
  else if (!headers.has("content-type") && response.ok) headers.set("content-type", "text/html; charset=utf-8");
  headers.set("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com 'sha256-bLmbZaYlWfiI6z1kpqmd9R3rvrNrIECftxf/Eajt3mc='; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://hevy.com");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (url.searchParams.has("v") && contentType && extension !== ".html") {
    headers.set("cache-control", "public, max-age=31536000, immutable");
  } else {
    headers.set("cache-control", "public, max-age=0, must-revalidate");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function decryptBundle(config, connection) {
  return decryptJson(connection.encryptedBundle, config.encryptionKeys, connection.userKey);
}

async function refreshIfNeeded({ store, config, hevy, connection, now, force = false }) {
  if (!force && connection.tokenExpiresAt > now + 60_000) {
    return { connection, bundle: await decryptBundle(config, connection), refreshed: false };
  }
  const leaseId = randomToken(18);
  const claimed = await store.claimRefresh(connection.userKey, leaseId, now, now + 30_000);
  if (!claimed) {
    throw new HevyError("Another request is refreshing this Hevy connection", {
      status: 409,
      code: "refresh_in_progress",
      retryAfter: 2,
    });
  }
  try {
    const currentBundle = await decryptBundle(config, claimed);
    if (!force && claimed.tokenExpiresAt > now + 60_000) {
      await store.releaseRefresh(connection.userKey, leaseId);
      return { connection: claimed, bundle: currentBundle, refreshed: false };
    }
    const tokens = await hevy.refresh(config, currentBundle.refreshToken);
    const bundle = {
      ...currentBundle,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
    };
    const tokenExpiresAt = now + Math.max(60, Number(tokens.expires_in) || 3600) * 1000;
    const encryptedBundle = await encryptJson(bundle, config.encryptionKeys[0], connection.userKey);
    const saved = await store.completeRefresh(
      connection.userKey,
      leaseId,
      encryptedBundle,
      tokenExpiresAt,
      now,
    );
    if (!saved) throw new HevyError("Refreshed Hevy tokens could not be saved safely");
    return {
      connection: { ...claimed, encryptedBundle, tokenExpiresAt },
      bundle,
      refreshed: true,
    };
  } catch (error) {
    await store.releaseRefresh(connection.userKey, leaseId).catch(() => {});
    throw error;
  }
}

export function createApp({ hevy = createHevyClient(), now = () => Date.now() } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const config = getConfig(env, request.url);
      const store = storeFromEnv(env);
      const currentTime = now();

      try {
        if (url.pathname === "/api/health" && request.method === "GET") {
          return json({ ok: true, configured: config.configured, scope: "read-workout" });
        }

        if (!config.configured || !store) {
          if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
            return json({ error: "connection_not_configured", demoAvailable: true }, 503);
          }
          return serveAssets(request, env);
        }

        if (url.pathname === "/auth/hevy/start") {
          if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
          if (!(await rateLimit(store, config, request, "auth-start", 30, currentTime))) {
            return json({ error: "rate_limited" }, 429, { "retry-after": "3600" });
          }
          const state = randomToken(32);
          const browserNonce = randomToken(32);
          await store.createOAuthState({
            stateHash: await sha256Hex(state),
            browserHash: await sha256Hex(browserNonce),
            createdAt: currentTime,
            expiresAt: currentTime + STATE_TTL_MS,
          });
          const authorize = new URL("https://hevy.com/oauth/authorize");
          authorize.searchParams.set("client_id", config.clientId);
          authorize.searchParams.set("redirect_uri", config.redirectUri);
          authorize.searchParams.set("state", state);
          return redirect(authorize.toString(), [
            setCookie(OAUTH_COOKIE, browserNonce, { maxAge: 600, path: "/auth" }),
          ]);
        }

        if (url.pathname === "/auth/callback" || url.pathname === "/auth/callback/") {
          if (request.method !== "GET") return htmlError("Method not allowed", "Use the Hevy authorization link.", 405);
          if (!(await rateLimit(store, config, request, "auth-callback", 30, currentTime))) {
            return htmlError("Too many attempts", "Wait before trying to connect Hevy again.", 429);
          }
          const state = url.searchParams.get("state") ?? "";
          const browserNonce = cookieValue(request, OAUTH_COOKIE) ?? "";
          const validState = state && browserNonce && await store.consumeOAuthState(
            await sha256Hex(state),
            await sha256Hex(browserNonce),
            currentTime,
          );
          if (!validState) {
            return htmlError(
              "Connection link expired",
              "Start the Hevy connection again from Plateau Autopsy.",
              400,
            );
          }
          if (url.searchParams.get("error")) {
            return redirect("/?connection=declined", [clearCookie(OAUTH_COOKIE, "/auth")]);
          }
          const code = url.searchParams.get("code");
          if (!code) return htmlError("Connection incomplete", "Hevy did not return an authorization code.", 400);

          const tokens = await hevy.exchangeCode(config, code);
          if (!tokens.user_id) throw new HevyError("Hevy token response did not identify the user");
          const userKey = await hmacHex(config.sessionPepper, `hevy-user:${tokens.user_id}`);
          const bundle = {
            userId: tokens.user_id,
            username: tokens.username ?? null,
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token,
          };
          const tokenExpiresAt = currentTime + Math.max(60, Number(tokens.expires_in) || 3600) * 1000;
          await store.upsertConnection({
            userKey,
            encryptedBundle: await encryptJson(bundle, config.encryptionKeys[0], userKey),
            tokenExpiresAt,
            createdAt: currentTime,
            updatedAt: currentTime,
          });
          const sessionRaw = randomToken(32);
          const csrfRaw = randomToken(32);
          await store.createSession({
            sessionHash: await hmacHex(config.sessionPepper, `session:${sessionRaw}`),
            userKey,
            csrfHash: await sha256Hex(csrfRaw),
            createdAt: currentTime,
            expiresAt: currentTime + SESSION_TTL_MS,
          });
          return redirect("/?connection=connected", [
            clearCookie(OAUTH_COOKIE, "/auth"),
            setCookie(SESSION_COOKIE, sessionRaw, { maxAge: SESSION_TTL_MS / 1000 }),
            setCookie("plateau_csrf", csrfRaw, { maxAge: SESSION_TTL_MS / 1000 }),
          ]);
        }

        if (url.pathname === "/api/session") {
          if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
          const record = await requireSession(store, config, request, currentTime);
          if (!record) return json({ connected: false, configured: true, scope: "read-workout" });
          const bundle = await decryptBundle(config, record.connection);
          return json({
            connected: true,
            configured: true,
            scope: "read-workout",
            username: bundle.username,
            csrfToken: cookieValue(request, "plateau_csrf"),
          });
        }

        if (url.pathname === "/api/analysis") {
          if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
          const record = await requireSession(store, config, request, currentTime);
          if (!record) return json({ error: "not_connected" }, 401);
          if (!(await rateLimit(store, config, request, "analysis", 120, currentTime))) {
            return json({ error: "rate_limited" }, 429, { "retry-after": "3600" });
          }
          let result;
          let refreshed;
          try {
            refreshed = await refreshIfNeeded({
              store, config, hevy, connection: record.connection, now: currentTime,
            });
            try {
              result = await hevy.fetchWorkouts(refreshed.bundle.accessToken, {
                maxPages: config.maxWorkoutPages,
              });
            } catch (error) {
              if (!(error instanceof HevyError) || error.code !== "hevy_reconnect_required") throw error;
              refreshed = await refreshIfNeeded({
                store,
                config,
                hevy,
                connection: refreshed.connection,
                now: currentTime,
                force: true,
              });
              result = await hevy.fetchWorkouts(refreshed.bundle.accessToken, {
                maxPages: config.maxWorkoutPages,
              });
            }
          } catch (error) {
            if (error instanceof HevyError && error.code === "hevy_reconnect_required") {
              await store.deleteConnection(record.connection.userKey);
            }
            throw error;
          }
          return json({
            connected: true,
            username: refreshed.bundle.username,
            ...buildAnalysis(result.workouts, url.searchParams.get("exercise"), result),
          });
        }

        if (url.pathname === "/api/disconnect") {
          if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
          const origin = request.headers.get("origin");
          if (origin && origin !== config.appOrigin) return json({ error: "invalid_origin" }, 403);
          const record = await requireSession(store, config, request, currentTime);
          if (!record) return json({ disconnected: true });
          const csrf = request.headers.get("x-csrf-token") ?? "";
          const csrfHash = await sha256Hex(csrf);
          if (!timingSafeEqual(csrfHash, record.session.csrfHash)) {
            return json({ error: "invalid_csrf" }, 403);
          }
          await store.deleteConnection(record.connection.userKey);
          return json(
            { disconnected: true, deleted: true },
            200,
            {
              "set-cookie": [clearCookie(SESSION_COOKIE), clearCookie("plateau_csrf")],
            },
          );
        }

        if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
          return json({ error: "not_found" }, 404);
        }
        return serveAssets(request, env);
      } catch (error) {
        if (error instanceof HevyError) {
          const headers = error.retryAfter ? { "retry-after": String(error.retryAfter) } : {};
          if (url.pathname.startsWith("/auth/")) {
            return htmlError("Hevy connection failed", error.message, error.status);
          }
          return json({ error: error.code, message: error.message }, error.status, headers);
        }
        console.error("Plateau Autopsy request failed", { path: url.pathname, name: error?.name });
        return json({ error: "internal_error" }, 500);
      }
    },
  };
}

export default createApp();
