const REQUIRED = [
  "HEVY_CLIENT_ID",
  "HEVY_CLIENT_SECRET",
  "HEVY_REDIRECT_URI",
  "TOKEN_ENCRYPTION_KEY",
  "SESSION_PEPPER",
];

export function getConfig(env, requestUrl) {
  const missing = REQUIRED.filter((name) => !env?.[name]);
  const appOrigin = env?.APP_ORIGIN || new URL(requestUrl).origin;
  let redirectUri = env?.HEVY_REDIRECT_URI || "";
  let validRedirect = false;
  try {
    const parsed = new URL(redirectUri);
    validRedirect = parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    validRedirect = false;
  }
  return {
    configured: missing.length === 0 && validRedirect && Boolean(env?.DB || env?.STORE),
    missing,
    validRedirect,
    appOrigin,
    redirectUri,
    clientId: env?.HEVY_CLIENT_ID || "",
    clientSecret: env?.HEVY_CLIENT_SECRET || "",
    encryptionKeys: [env?.TOKEN_ENCRYPTION_KEY, env?.TOKEN_ENCRYPTION_KEY_PREVIOUS].filter(Boolean),
    sessionPepper: env?.SESSION_PEPPER || "",
    maxWorkoutPages: Math.min(30, Math.max(1, Number(env?.MAX_WORKOUT_PAGES || 20))),
  };
}
