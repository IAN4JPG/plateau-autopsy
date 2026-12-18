# Plateau Autopsy

Plateau Autopsy is an independent Best Insight project for Hevy Labs. It is not affiliated with, endorsed by, or operated by Hevy.

When a lift stops moving, Plateau Autopsy separates three possible constraints:

1. Top-end strength is flat.
2. Volume rises while peak strength does not.
3. Fatigue inside the session is getting worse.

The interface is the Dead Lift File: a competition platform crossed with a forensic case file. The first screen states the stalled load, verdict, confidence, and next decision beside a calibrated plate. Judges scrub comparable sessions on the dissection bench, watch the loaded sleeve and set incisions change, read examiner findings, then write the next attempt card. Plate colors encode real denominations, not decoration.

## Status

- Worker demo: https://plateau-autopsy.cavalierout.workers.dev/
- Privacy policy: https://plateau-autopsy.cavalierout.workers.dev/privacy.html
- GitHub Pages mirror: https://ian4jpg.github.io/plateau-autopsy/
- Hevy app: Development, private, scope `read-workout`
- Backend: Cloudflare Worker and D1 deployed; OAuth configured with `read-workout` only
- Contest entry: not submitted yet

The Worker site offers fictional demo data and live read-only analysis after Hevy authorization. The GitHub Pages mirror remains demo-only. An empty Hevy account produces an honest empty state rather than an invented diagnosis.

## Architecture

- One Worker serves the frontend and backend from the same origin.
- D1 stores hashed OAuth state, hashed session and CSRF identifiers, rate-limit buckets, and AES-GCM encrypted Hevy token bundles.
- Raw workouts are analyzed in memory and are not stored.
- OAuth state is random, browser-bound, single-use, and expires in 10 minutes.
- Hevy's official OAuth guide does not document PKCE, so no undocumented PKCE parameters are sent.
- Access-token refresh is serialized per connection because Hevy refresh tokens are single-use and rotate.
- Workout pagination uses `page` and `pageSize=10`, capped at 20 pages by default.
- Empty, sparse, and unsupported exercise states are explicit. Warmup sets are excluded and exercises are grouped by `exercise_template_id`.
- Disconnect deletes the stored connection and sessions. If access is revoked in Hevy, the next rejected API or refresh attempt deletes the stored connection and sessions before asking the user to reconnect.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the free-tier assessment, required secrets, deployment sequence, and rotation procedure.

## Run the demo locally

```bash
python3 -m http.server 8765
```

Open `http://127.0.0.1:8765`.

## Test

```bash
npm test
```

The test suite covers the diagnosis engine, template grouping, warmup exclusion, token encryption, Hevy pagination, 429 handling, mapper states, OAuth state replay, callback session creation, refresh rotation, CSRF protection, and disconnect deletion with mocks.

## Hevy integration boundaries

The initial integration requests only `read-workout`. It does not request routine, body measurement, profile, or write scopes. Secrets belong in Cloudflare's secret manager, never in this repository or the browser. Hevy data is not sold, used to train AI models, or combined across users for benchmarking.

## Judge demo in 60 seconds

1. Open the demo. The Bench Press verdict appears immediately.
2. Read the decision: keep the top weight, cut the final back-off, and retest in seven days.
3. Inspect the evidence: estimated 1RM is flat while rep falloff worsens.
4. Move the probe slider to show what would count as progress.
5. Open the empty-data state to verify that the app refuses to invent insight.
6. In live mode, connect Hevy and repeat the same diagnosis on the judge's own read-only workout history. Empty, sparse, unsupported, and truncated histories are labelled explicitly.
