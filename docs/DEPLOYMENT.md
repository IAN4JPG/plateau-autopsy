# Plateau Autopsy deployment

Status on 18 December 2026: the Worker and D1 database are deployed at https://plateau-autopsy.cavalierout.workers.dev/. The D1 migration is applied. Hevy client credentials and internal encryption/session secrets are stored only as Cloudflare secrets. `/api/health` reports `configured: true` with scope `read-workout`. The developer account has completed connect, empty live analysis, refresh persistence, disconnect deletion, and reconnect testing.

## Architecture

- Cloudflare Workers serves the static frontend and backend from one origin.
- Cloudflare D1 stores OAuth state hashes, session hashes, CSRF hashes, rate-limit buckets, and AES-GCM encrypted Hevy token bundles.
- Raw workouts are fetched from Hevy for the signed-in user, analyzed in memory, and not stored.
- The Hevy app requests only `read-workout`.
- Hevy's official OAuth documentation specifies a random `state`, server-side code exchange, one-hour access tokens, and single-use rotating refresh tokens. It does not document PKCE, so this implementation does not send undocumented PKCE parameters.
- OAuth state is random, bound to a short-lived HttpOnly browser cookie, expires in 10 minutes, and is consumed once.
- Refresh is serialized with a D1 lease per connection so the same single-use refresh token is not refreshed concurrently.
- Disconnect deletes the connection and all of its sessions from D1. Users can also disconnect the app in Hevy profile settings under Apps and AI plugins; when the next API or refresh attempt is rejected as revoked, the Worker deletes the stored connection and sessions before asking the user to reconnect.

## Free-tier fit

Cloudflare's official Workers pricing page lists a Workers Free plan with 100,000 requests per day, 10 ms CPU per invocation, D1 with 5 million rows read and 100,000 rows written per day, and 5 GB D1 storage. The app caps workout pagination at 20 pages of 10 workouts by default, inside the Workers Free subrequest limit. Exceeding a free limit fails operations rather than creating a paid overage on the Free plan.

On 18 December 2026 the connected account had no paid entitlements, no existing Workers, and no D1 databases before this deployment. The workers.dev subdomain, D1 database, migration, Worker, and Static Assets were created through the Cloudflare API without a card, upgrade, purchase, or paid-plan gate. The subscription endpoint was not readable through the connector, so the account plan label itself was not directly returned; the no-cost evidence is the empty entitlement list plus successful free-resource creation without any billing action.

## Required configuration

Production secrets, entered only in Cloudflare's secret manager or through Wrangler's masked prompt:

- `HEVY_CLIENT_ID` (set in Cloudflare)
- `HEVY_CLIENT_SECRET` (rotated in Hevy and entered directly into Cloudflare)
- `TOKEN_ENCRYPTION_KEY` (set during the 18 December 2026 deployment)
- `SESSION_PEPPER` (set during the 18 December 2026 deployment)

Non-secret variables in `wrangler.jsonc`:

- `APP_ORIGIN=https://plateau-autopsy.cavalierout.workers.dev`
- `HEVY_REDIRECT_URI=https://plateau-autopsy.cavalierout.workers.dev/auth/callback`
- `MAX_WORKOUT_PAGES=20`

Optional secret:

- `TOKEN_ENCRYPTION_KEY_PREVIOUS` during encryption-key rotation

`TOKEN_ENCRYPTION_KEY` must be a base64url-encoded 32-byte random key. `SESSION_PEPPER` must be a long random value. Never paste either value, the Hevy client secret, an authorization code, or a token into chat, GitHub, logs, or `.env.example`.

## Deployment record and remaining sequence

Completed on 18 December 2026:

1. Created the account workers.dev subdomain `cavalierout`.
2. Created D1 database `plateau-autopsy` in APAC with read replication disabled.
3. Applied `migrations/0001_initial.sql` and recorded it in `d1_migrations`.
4. Deployed Worker version 1 with Static Assets, D1 binding `DB`, assets binding `ASSETS`, non-secret origin variables, and generated `TOKEN_ENCRYPTION_KEY` plus `SESSION_PEPPER` secrets.
5. Enabled the workers.dev route and disabled preview URLs.
6. Verified demo and privacy HTTP 200, health `configured: false`, and session plus callback HTTP 503 `connection_not_configured`.

Remaining before integration review and Labs submission:

1. Capture final screenshots and a 60-second demo using fictional demo data plus the empty live state.
2. Test with at least one additional genuine Hevy account that has comparable weighted sessions, within the 10-account development limit.
3. Confirm the Developer Portal review form fields and support contact.
4. Submit integration review only after the user approves the exact preview.
5. Submit the Labs entry only after review requirements and the working judge link are clear.

Important: a future Worker upload must preserve existing secret bindings. Do not redeploy with a bindings list that omits `TOKEN_ENCRYPTION_KEY` or `SESSION_PEPPER`, because replacing bindings can remove them.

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
