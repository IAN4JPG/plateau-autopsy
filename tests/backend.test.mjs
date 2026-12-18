import test from "node:test";
import assert from "node:assert/strict";
import { base64UrlEncode, decryptJson, encryptJson } from "../src/crypto.js";
import { createHevyClient, HevyError } from "../src/hevy.js";
import { buildAnalysis } from "../src/mapper.js";
import { MemoryStore } from "../src/store.js";
import { createApp } from "../src/worker.js";
import { sampleWorkouts } from "../sample-data.js";

const encryptionKey = base64UrlEncode(new Uint8Array(32).fill(7));
const env = () => ({
  STORE: new MemoryStore(),
  HEVY_CLIENT_ID: "client-id",
  HEVY_CLIENT_SECRET: "client-secret",
  HEVY_REDIRECT_URI: "https://plateau.example/auth/callback",
  APP_ORIGIN: "https://plateau.example",
  TOKEN_ENCRYPTION_KEY: encryptionKey,
  SESSION_PEPPER: "test-session-pepper",
});

function cookieHeader(response) {
  const values = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie")];
  return values.filter(Boolean).map((value) => value.split(";")[0]).join("; ");
}

test("encrypts token bundles with authenticated associated data", async () => {
  const encrypted = await encryptJson({ refreshToken: "secret" }, encryptionKey, "user-key");
  assert.doesNotMatch(encrypted, /secret/);
  assert.deepEqual(await decryptJson(encrypted, [encryptionKey], "user-key"), { refreshToken: "secret" });
  await assert.rejects(() => decryptJson(encrypted, [encryptionKey], "other-user"));
});

test("Hevy client paginates workouts and surfaces 429 without retrying", async () => {
  let calls = 0;
  const client = createHevyClient({
    fetchImpl: async (url) => {
      calls += 1;
      const page = Number(new URL(url).searchParams.get("page"));
      return Response.json({ page, page_count: 2, workouts: [{ id: `w${page}` }] });
    },
  });
  const result = await client.fetchWorkouts("token", { maxPages: 20 });
  assert.equal(calls, 2);
  assert.equal(result.workouts.length, 2);

  let limitedCalls = 0;
  const limited = createHevyClient({
    fetchImpl: async () => {
      limitedCalls += 1;
      return new Response("", { status: 429, headers: { "retry-after": "90" } });
    },
  });
  await assert.rejects(
    () => limited.fetchWorkouts("token"),
    (error) => error instanceof HevyError && error.status === 429 && error.retryAfter === 90,
  );
  assert.equal(limitedCalls, 1);
});

test("Hevy token exchange uses the official endpoint and Workers-safe redirect mode", async () => {
  let request;
  const client = createHevyClient({
    fetchImpl: async (url, options) => {
      request = { url, options };
      return Response.json({
        access_token: "access",
        refresh_token: "refresh",
        expires_in: 3600,
        user_id: "user-1",
      });
    },
  });
  await client.exchangeCode(
    { clientId: "client-id", clientSecret: "client-secret", redirectUri: "https://plateau.example/auth/callback" },
    "auth-code",
  );
  assert.equal(request.url, "https://hevy.com/api/token");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "manual");
  assert.equal(request.options.headers["content-type"], "application/x-www-form-urlencoded");
  const body = new URLSearchParams(request.options.body);
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code"), "auth-code");
  assert.equal(body.get("client_id"), "client-id");
  assert.equal(body.get("client_secret"), "client-secret");
  assert.equal(body.has("redirect_uri"), false);

  const invalidClient = createHevyClient({
    fetchImpl: async () => Response.json(
      { error: "invalid_client", error_description: "Invalid client credentials" },
      { status: 401 },
    ),
  });
  await assert.rejects(
    () => invalidClient.exchangeCode({ clientId: "bad", clientSecret: "bad" }, "bad"),
    (error) => error instanceof HevyError && error.status === 401 && error.code === "hevy_authorization_failed",
  );

  const redirecting = createHevyClient({
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://example.com" } }),
  });
  await assert.rejects(
    () => redirecting.exchangeCode({ clientId: "id", clientSecret: "secret" }, "code"),
    /unexpected redirect/,
  );
});

test("mapper separates empty, sparse, unsupported, and supported exercises", () => {
  assert.equal(buildAnalysis([], null).status, "empty");
  assert.equal(buildAnalysis(sampleWorkouts.slice(0, 2), "bench-press").status, "insufficient");
  const unsupported = buildAnalysis([{
    id: "run",
    start_time: "2026-12-01T10:00:00Z",
    exercises: [{
      exercise_template_id: "treadmill",
      title: "Treadmill",
      sets: [{ type: "normal", weight_kg: null, reps: null, distance_meters: 1000, duration_seconds: 300 }],
    }],
  }], "treadmill");
  assert.equal(unsupported.status, "unsupported");
  assert.match(unsupported.message, /Duration|Distance/);
  assert.equal(buildAnalysis(sampleWorkouts, "bench-press").status, "fatigue-plateau");
});

test("OAuth callback is state-bound, one-time, and disconnect deletes the connection", async () => {
  const testEnv = env();
  let exchangeCalls = 0;
  const app = createApp({
    now: () => 1_800_000_000_000,
    hevy: {
      async exchangeCode(config, code) {
        exchangeCalls += 1;
        assert.equal(config.redirectUri, "https://plateau.example/auth/callback");
        assert.equal(code, "auth-code");
        return {
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          user_id: "user-1",
          username: "lifter",
        };
      },
      async refresh() { throw new Error("not expected"); },
      async fetchWorkouts(token) {
        assert.equal(token, "access-1");
        return { workouts: sampleWorkouts, pageCount: 1, truncated: false };
      },
    },
  });

  const start = await app.fetch(new Request("https://plateau.example/auth/hevy/start"), testEnv);
  assert.equal(start.status, 303);
  const authorize = new URL(start.headers.get("location"));
  assert.equal(authorize.origin, "https://hevy.com");
  assert.equal(authorize.searchParams.get("redirect_uri"), "https://plateau.example/auth/callback");
  assert.equal(authorize.searchParams.has("code_challenge"), false);
  const state = authorize.searchParams.get("state");
  const oauthCookie = cookieHeader(start);

  const callbackUrl = `https://plateau.example/auth/callback?code=auth-code&state=${state}`;
  const callback = await app.fetch(new Request(callbackUrl, { headers: { cookie: oauthCookie } }), testEnv);
  assert.equal(callback.status, 303);
  assert.equal(exchangeCalls, 1);
  const sessionCookie = cookieHeader(callback);
  assert.match(sessionCookie, /plateau_session=/);

  const replay = await app.fetch(new Request(callbackUrl, { headers: { cookie: oauthCookie } }), testEnv);
  assert.equal(replay.status, 400);
  assert.equal(exchangeCalls, 1);

  const session = await app.fetch(
    new Request("https://plateau.example/api/session", { headers: { cookie: sessionCookie } }),
    testEnv,
  );
  const sessionPayload = await session.json();
  assert.equal(sessionPayload.connected, true);
  assert.equal(sessionPayload.username, "lifter");

  const analysis = await app.fetch(
    new Request("https://plateau.example/api/analysis?exercise=bench-press", {
      headers: { cookie: sessionCookie },
    }),
    testEnv,
  );
  assert.equal(analysis.status, 200);
  assert.equal((await analysis.json()).status, "fatigue-plateau");

  const badDisconnect = await app.fetch(new Request("https://plateau.example/api/disconnect", {
    method: "POST",
    headers: { cookie: sessionCookie, origin: "https://plateau.example", "x-csrf-token": "wrong" },
  }), testEnv);
  assert.equal(badDisconnect.status, 403);

  const disconnect = await app.fetch(new Request("https://plateau.example/api/disconnect", {
    method: "POST",
    headers: {
      cookie: sessionCookie,
      origin: "https://plateau.example",
      "x-csrf-token": sessionPayload.csrfToken,
    },
  }), testEnv);
  assert.equal(disconnect.status, 200);
  assert.equal(testEnv.STORE.connections.size, 0);
  assert.equal(testEnv.STORE.sessions.size, 0);
});

test("expired access token refreshes once and stores the rotated refresh token encrypted", async () => {
  const testEnv = env();
  let refreshCalls = 0;
  let now = 1_800_000_000_000;
  const app = createApp({
    now: () => now,
    hevy: {
      async exchangeCode() {
        return {
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 60,
          user_id: "user-1",
          username: "lifter",
        };
      },
      async refresh(config, refreshToken) {
        refreshCalls += 1;
        assert.equal(refreshToken, "refresh-1");
        return { access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 };
      },
      async fetchWorkouts(token) {
        assert.equal(token, "access-2");
        return { workouts: sampleWorkouts, pageCount: 1, truncated: false };
      },
    },
  });
  const start = await app.fetch(new Request("https://plateau.example/auth/hevy/start"), testEnv);
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const callback = await app.fetch(new Request(
    `https://plateau.example/auth/callback?code=x&state=${state}`,
    { headers: { cookie: cookieHeader(start) } },
  ), testEnv);
  const sessionCookie = cookieHeader(callback);
  now += 120_000;
  const analysis = await app.fetch(new Request("https://plateau.example/api/analysis", {
    headers: { cookie: sessionCookie },
  }), testEnv);
  assert.equal(analysis.status, 200);
  assert.equal(refreshCalls, 1);
  const [connection] = testEnv.STORE.connections.values();
  assert.doesNotMatch(connection.encryptedBundle, /refresh-2|access-2/);
  const bundle = await decryptJson(connection.encryptedBundle, [encryptionKey], connection.userKey);
  assert.equal(bundle.refreshToken, "refresh-2");
});

test("revoked Hevy access deletes stored connection and sessions", async () => {
  const testEnv = env();
  const app = createApp({
    now: () => 1_800_000_000_000,
    hevy: {
      async exchangeCode() {
        return {
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          user_id: "user-1",
          username: "lifter",
        };
      },
      async refresh() {
        throw new HevyError("Hevy authorization expired or was revoked", {
          status: 401,
          code: "hevy_reconnect_required",
        });
      },
      async fetchWorkouts() {
        throw new HevyError("Hevy authorization expired or was revoked", {
          status: 401,
          code: "hevy_reconnect_required",
        });
      },
    },
  });
  const start = await app.fetch(new Request("https://plateau.example/auth/hevy/start"), testEnv);
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const callback = await app.fetch(new Request(
    `https://plateau.example/auth/callback?code=x&state=${state}`,
    { headers: { cookie: cookieHeader(start) } },
  ), testEnv);
  const sessionCookie = cookieHeader(callback);
  const analysis = await app.fetch(new Request("https://plateau.example/api/analysis", {
    headers: { cookie: sessionCookie },
  }), testEnv);
  assert.equal(analysis.status, 401);
  assert.equal((await analysis.json()).error, "hevy_reconnect_required");
  assert.equal(testEnv.STORE.connections.size, 0);
  assert.equal(testEnv.STORE.sessions.size, 0);
});

test("static assets receive browser security headers", async () => {
  const testEnv = {
    ...env(),
    ASSETS: {
      async fetch() {
        return new Response("<!doctype html><title>Plateau Autopsy</title>", {
          headers: { "content-type": "text/html" },
        });
      },
    },
  };
  const app = createApp();
  const response = await app.fetch(new Request("https://plateau.example/"), testEnv);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("static CSS and JS get explicit MIME types even when Assets omits them", async () => {
  const testEnv = {
    ...env(),
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        return new Response(path.endsWith(".css") ? "body{}" : "export {};", { headers: {} });
      },
    },
  };
  const app = createApp();
  const css = await app.fetch(new Request("https://plateau.example/styles.css?v=abc"), testEnv);
  assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
  assert.equal(css.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.match(css.headers.get("content-security-policy"), /fonts\.googleapis\.com/);
  assert.match(css.headers.get("content-security-policy"), /sha256-bLmbZaYlWfiI6z1kpqmd9R3rvrNrIECftxf\/Eajt3mc=/);
  const js = await app.fetch(new Request("https://plateau.example/app.js?v=abc"), testEnv);
  assert.equal(js.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(js.headers.get("x-content-type-options"), "nosniff");
});
