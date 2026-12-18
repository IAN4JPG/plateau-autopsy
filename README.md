# Plateau Autopsy

Plateau Autopsy is an independent Best Insight concept for Hevy Labs. It is not affiliated with, endorsed by, or operated by Hevy.

When a lift stops moving, Plateau Autopsy separates three possible constraints:

1. Top-end strength is flat.
2. Volume rises while peak strength does not.
3. Fatigue inside the session is getting worse.

The first screen gives one diagnosis, the evidence behind it, a confidence level, and a concrete next-session decision. It is deliberately not a generic totals dashboard.

## Public demo

- Website: https://ian4jpg.github.io/plateau-autopsy/
- Privacy policy: https://ian4jpg.github.io/plateau-autopsy/privacy.html
- Temporary OAuth callback: https://ian4jpg.github.io/plateau-autopsy/auth/callback/

The public demo uses fictional sample data only. It does not connect to Hevy, ask for credentials, store tokens, or send workout data to the project. The callback page is static and does not complete OAuth or exchange an authorization code.

## Run locally

```bash
python3 -m http.server 8765
```

Open `http://127.0.0.1:8765`.

## Test

```bash
node --test
```

## Current prototype

- Realistic seven-session fictional demo data.
- Exercise selector.
- Fatigue plateau verdict with evidence and confidence.
- Session chart and rep-falloff table.
- Next-session probe simulator.
- Honest empty-data state.
- No account, token, secret, network call, or write access.

## Intended Hevy integration

The initial integration will request only `workout:read`. It will not request routine, body measurement, profile, or write scopes for the MVP.

OAuth code exchange and refresh-token rotation must run server-side. Secrets belong in a deployment secret manager, never in this repository or the browser. Stored Hevy data and tokens will be deleted without undue delay after disconnect or a deletion request. Hevy data will not be sold, used to train AI models, or combined across users for benchmarking.

## Judge demo in 60 seconds

1. Open the demo. The Bench Press verdict appears immediately.
2. Read the decision: keep the top weight, cut the final back-off, and retest in seven days.
3. Inspect the evidence: estimated 1RM is flat while rep falloff worsens.
4. Move the probe slider to show what would count as progress.
5. Open the empty-data state to verify that the app refuses to invent insight.
