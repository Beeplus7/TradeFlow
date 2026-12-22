# Bundle split plan

No visual redesign. FIRE, dock, account, and Captain stay on their current routes.

## What the large numbers are

The trade-journey route chunk is a few kilobytes. Captain Ignition is a separate iframe artifact under `/artifacts/tradeflow-captain-ignition/`. The large first-load file is `entry-*.js`, which holds React DOM, Expo Router, and the app shell.

Admin Command OS is already a separate artifact iframe. Charts and editors used by Captain live in that artifact, not in the trade-journey route chunk.

## Safe wins in this cleanup

- nginx gzip for JavaScript and JSON on tradflow.online
- Keep route chunks and Captain/Admin artifacts as separate files
- Record raw and gzip bytes in `docs/evidence/bundle-report.json`

## Parked refactor

Splitting React DOM or the root layout out of `entry-*.js` needs a Metro config change and a full signed-in pass of home, trade-journey, account, FIRE, and dock. That is parked. Do not do it in this cleanup.

A later split can:

1. Add an Expo web async-chunk config and confirm route chunks still load.
2. Lazy-load admin-only client modules if any remain in the entry graph.
3. Re-measure first load on `/` and `/app/trade-journey`.
4. Stop if FIRE, dock, or account regress.
