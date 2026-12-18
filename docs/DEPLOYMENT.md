# Plateau Autopsy deployment

Status on 18 December 2026: the Worker backend is implemented and mock-tested, but it has not been deployed. The public GitHub Pages site remains demo-only. Do not connect a Hevy account until the Worker, D1 database, secrets, and exact redirect URI below are verified together.

## Architecture

- Cloudflare Workers serves the static frontend and backend from one origin.
- Cloudflare D1 stores OAuth state hashes, session hashes, CSRF hashes, rate-limit buckets, and AES-GCM encrypted Hevy token bundles.
- Raw workouts are fetched from Hevy for the signed-in user, analyzed in memory, and not stored.
- The Hevy app requests only `read-workout`.
- Hevy's official OAuth documentation specifies a random `state`, server-side code exchange, one-hour access tokens, and single-use rotating refresh tokens. It does not document PKCE, so this implementation does not send undocumented PKCE parameters.
- OAuth state is random, bound to a short-lived HttpOnly browser cookie, expires in 10 minutes, and is consumed once.
- Refresh is serialized with a D1 lease per connection so the same single-use refresh token is not refreshed concurrently.
- Disconnect deletes the connection and all of its sessions from D1. Hevy does not document a token revocation endpoint in the OAuth guide, so users can also disconnect the app in Hevy profile settings under Apps and AI plugins.

## Free-tier fit

Cloudflare's official Workers pricing page lists a Workers Free plan with 100,000 requests per day, 10 ms CPU per invocation, D1 with 5 million rows read and 100,000 rows written per day, and 5 GB D1 storage. The app caps workout pagination at 20 pages of 10 workouts by default, inside the Workers Free subrequest limit. Exceeding a free limit fails operations rather than creating a paid overage on the Free plan.

This does not prove the user's current Cloudflare account is on the Free plan or that Muse's Cloudflare connector can deploy. On 18 December 2026 the system Cloudflare connector reported `not_connected`. The existing custom Cloudflare connection is documented as a Workers AI token, not a Workers deployment credential. Do not deploy to the user's account until the account, plan, and deployment permission are verified and the user approves the exact deployment preview.

## Required configuration

Production secrets, entered only in Cloudflare's secret manager or through Wrangler's masked prompt:

- `HEVY_CLIENT_ID`
- `HEVY_CLIENT_SECRET`
- `HEVY_REDIRECT_URI`
- `TOKEN_ENCRYPTION_KEY`
- `SESSION_PEPPER`

Optional:

- `APP_ORIGIN`
- `TOKEN_ENCRYPTION_KEY_PREVIOUS` during encryption-key rotation
- `MAX_WORKOUT_PAGES`, default `20`, maximum `30`

`TOKEN_ENCRYPTION_KEY` must be a base64url-encoded 32-byte random key. `SESSION_PEPPER` must be a long random value. Never paste either value, the Hevy client secret, an authorization code, or a token into chat, GitHub, logs, or `.env.example`.

## Deployment sequence after approval

1. Verify the Cloudflare account and Workers Free plan. Stop if a card or paid upgrade is requested.
2. Install dependencies with `npm install`.
3. Create D1 with `npm run d1:create`.
4. Put the returned database ID in `wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`.
5. Apply the remote migration with `npm run d1:migrate:remote`.
6. Deploy once with `npm run deploy` to obtain the exact `workers.dev` origin.
7. Set `APP_ORIGIN` to that origin and `HEVY_REDIRECT_URI` to `<origin>/auth/callback` as Worker secrets or variables according to the final Wrangler configuration.
8. Add the exact Worker callback as a redirect URI in the Hevy Developer Portal. Keep the GitHub Pages callback only if it is still needed for the demo record.
9. Rotate the Hevy client secret in the Developer Portal and enter the new value directly into Cloudflare as `HEVY_CLIENT_SECRET`. The first secret was shown once and was not stored, so it must not be reused from memory or chat.
10. Enter `HEVY_CLIENT_ID`, `TOKEN_ENCRYPTION_KEY`, and `SESSION_PEPPER` directly into Cloudflare secrets.
11. Redeploy, then verify `/api/health`, demo mode, privacy page, OAuth start redirect, state rejection, callback, analysis, refresh, disconnect deletion, and the 10-account development limit with the developer's own account first.
12. Submit for Hevy integration review only after the live flow passes. Submit the Labs entry only after review requirements and the working judge link are clear.

## Local development

Copy the names from `.env.example` into `.dev.vars`, fill them locally, create the local D1 schema with `npm run d1:migrate:local`, and run `npm run dev`. `.dev.vars` is ignored by Git and excluded from static assets.

Run tests with:

```bash
npm test
```

## Secret rotation

- Hevy client secret: rotate in the Hevy Developer Portal, then update the Cloudflare secret immediately. Existing user refresh tokens are separate from the client secret, but token exchange and refresh need the current client secret.
- Token encryption key: set the old key as `TOKEN_ENCRYPTION_KEY_PREVIOUS`, set a new `TOKEN_ENCRYPTION_KEY`, let active connections refresh or reconnect so bundles are re-encrypted, then remove the previous key after verification.
- Session pepper: changing it invalidates existing session and user lookup hashes. Treat it as a forced disconnect and communicate that before rotating.
