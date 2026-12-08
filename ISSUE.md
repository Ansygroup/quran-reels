# Autopilot cannot be turned on from the site

Found 2026-12-08. Status: fixed by the /account page below, pending the first real sign-in.

## What was wrong
- The backend is complete: `/api/oauth/start`, `/api/oauth/callback`, `/api/autopilot`
  (`set_enabled`), `/api/publish` in `src/autopilot/routes.mjs`.
- The only UI with "connect a YouTube channel" and the enable toggle is
  `public/js/autopilot-ui.js`. No page mounted it ("the account page is not on main",
  says the file's own header) and `/account` did not exist, although the OAuth callback
  redirects to `/account?youtube=...`.
- b664ce44d deleted `autopilot-ui.js` as dead. That was wrong (restored in the next commit).
- KV state at the time: the single autopilot record `enabled:false`,
  `last_error: "[token] /api/cron/token 404 لا توجد قناة مرتبطة"`, and `u:<uid>` `conns: []`.
  So the daily GitHub run reported `day YYYY-MM-DD: 0 due` and never published anything.

## Fix
- `/account/`: Google sign-in (GIS) -> Firebase ID token -> `window.QRAutopilotToken` ->
  `autopilot-ui.js` panel (connect channel, enable). `/autopilot` redirects there.
- Needs outside the repo (not verified from here): the site origin must be an authorized
  JavaScript origin of the Google OAuth client in `/api/app-config` and an authorized domain
  in the Firebase project. If sign-in shows the error message, check those two first.

## Still open
- After the user connects a channel and enables autopilot, the daily GitHub workflow
  (`.github/workflows/autopilot.yml`, legacy `/api/cron/*` path) only sees legacy `ap:<uid>`
  records. The new `ap:set:<uid>` model is published by the worker's own `scheduled` handler
  (`*/15`). Confirm which path publishes before re-enabling the GitHub schedule.

## Open: the generator still runs from the `cloudflare-deploy` branch

`.github/workflows/autopilot.yml` checks out `ref: cloudflare-deploy`, not `main`.
That branch is 254 commits behind main and 160 ahead of it: it holds the generator
(`scripts/gha_autopilot.js`) and a newer `lib/autopilot.js` (+144/-15, the
`RECITERS_PUBLIC_ONLY` rights guardrail and `toPublicRecipe`) next to older copies of
site files. On 2026-12-08 the generator script, its two tests and the `lib/autopilot.js`
delta were copied onto main, so main now carries the rights guardrail. The branch itself
is still what the workflow runs.

To finish: change `ref: cloudflare-deploy` to `ref: main` in
`.github/workflows/autopilot.yml` and archive the branch. The `ref` change needs a token
with the `workflow` scope (the current one is refused:
"refusing to allow a Personal Access Token to create or update workflow ... without
`workflow` scope"), so it waits for the user or a scoped token.
