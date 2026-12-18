export class HevyError extends Error {
  constructor(message, { status = 502, code = "hevy_unavailable", retryAfter = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

function retryAfterSeconds(response) {
  const value = response.headers.get("retry-after");
  if (!value) return 60;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(3600, Math.ceil(seconds));
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.min(3600, Math.max(1, Math.ceil((date - Date.now()) / 1000)));
  return 60;
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new HevyError("Hevy returned an unreadable response");
  }
}

export function createHevyClient({ fetchImpl = fetch } = {}) {
  async function tokenRequest(config, fields) {
    const body = new URLSearchParams({
      ...fields,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    });
    let response;
    try {
      response = await fetchImpl("https://hevy.com/api/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body,
        // Workers rejects redirect:"error" unless a compatibility flag is enabled.
        // Manual mode lets us reject redirects without following them.
        redirect: "manual",
      });
    } catch {
      throw new HevyError("Hevy token service could not be reached");
    }
    if (response.status >= 300 && response.status < 400) {
      throw new HevyError("Hevy token service returned an unexpected redirect");
    }
    if (response.status === 429) {
      throw new HevyError("Hevy rate limit reached", {
        status: 429,
        code: "hevy_rate_limited",
        retryAfter: retryAfterSeconds(response),
      });
    }
    const payload = await readJson(response);
    if (!response.ok) {
      const revoked = fields.grant_type === "refresh_token" && (response.status === 400 || response.status === 401);
      throw new HevyError(
        revoked ? "Hevy authorization expired or was revoked" : "Hevy authorization could not be completed",
        {
          status: response.status === 400 || response.status === 401 ? 401 : 502,
          code: revoked ? "hevy_reconnect_required" : "hevy_authorization_failed",
        },
      );
    }
    if (!payload?.access_token || !payload?.refresh_token) {
      throw new HevyError("Hevy token response was incomplete");
    }
    return payload;
  }

  return {
    exchangeCode(config, code) {
      return tokenRequest(config, { grant_type: "authorization_code", code });
    },

    refresh(config, refreshToken) {
      return tokenRequest(config, { grant_type: "refresh_token", refresh_token: refreshToken });
    },

    async fetchWorkouts(accessToken, { maxPages = 20 } = {}) {
      const workouts = [];
      let page = 1;
      let pageCount = 1;
      while (page <= Math.min(pageCount, maxPages)) {
        const url = new URL("https://api.hevyapp.com/v1/workouts");
        url.searchParams.set("page", String(page));
        url.searchParams.set("pageSize", "10");
        let response;
        try {
          response = await fetchImpl(url, {
            headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
            redirect: "manual",
          });
        } catch {
          throw new HevyError("Hevy workout service could not be reached");
        }
        if (response.status >= 300 && response.status < 400) {
          throw new HevyError("Hevy workout service returned an unexpected redirect");
        }
        if (response.status === 429) {
          throw new HevyError("Hevy rate limit reached", {
            status: 429,
            code: "hevy_rate_limited",
            retryAfter: retryAfterSeconds(response),
          });
        }
        if (response.status === 401 || response.status === 403) {
          throw new HevyError("Hevy authorization expired or was revoked", {
            status: 401,
            code: "hevy_reconnect_required",
          });
        }
        const payload = await readJson(response);
        if (!response.ok || !Array.isArray(payload?.workouts)) {
          throw new HevyError("Hevy workouts could not be read");
        }
        workouts.push(...payload.workouts);
        pageCount = Number.isInteger(payload.page_count) && payload.page_count > 0 ? payload.page_count : page;
        page += 1;
      }
      return { workouts, pageCount, truncated: pageCount > maxPages };
    },
  };
}
