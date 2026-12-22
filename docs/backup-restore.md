# TradeFlow backup and restore

Do not restore a dump over the live Supabase project. A restore replaces member, wallet, and journey rows.

## Actual backup location and type

- Directory on the VPS: `/var/www/tradeflow/backups/`
- Accepted dump: `/var/www/tradeflow/backups/tradeflow-20261221-045309.dump`
- Format: PostgreSQL custom (`pg_dump -Fc`), schemas `public` and `auth`
- Size of that dump: 362394 bytes
- Other files in that directory include zero-byte failed attempts. Use only a dump whose `pg_restore --list` succeeds.

Repo `backups/` is gitignored. Deploy excludes `backups/` so rsync does not delete the VPS dumps.

## Latest proof

The accepted proof is the 21 Dec 2026 custom-format dump, restored into an ephemeral Postgres 17 database named `tradeflow_restore_test` on the VPS, then dropped. Production was not modified. Details are in `docs/evidence/BACKUP-EVIDENCE-20261221.md`.

`/api/readiness` reports `backup_proof_at` and `backup_age_hours`. `backup_age_alert` is true when that proof is older than 24 hours. The alert does not delete or replace live data.

Proof time comes from the newer of:

- `TRADEFLOW_GATE_BACKUP_PROOF_AT`
- `/var/www/tradeflow/backups/latest-proof.json` written by a successful daily dump

## Daily proof automation

`node server/scripts/tradeflow-daily-backup.mjs` writes a UTC timestamped custom dump, runs `pg_restore --list`, writes `latest-proof.json`, and appends success or failure to `backups/backup-log.jsonl`.

The script needs `SUPABASE_DB_URL` or `DATABASE_URL`. Those names are not in the production env. Until the owner adds a dump credential, the script logs `db_url_missing` and exits 1. Installing the daily cron is also an owner step.

The worker logs `backup_age_alert` on each heartbeat. It does not take a dump.

## Restore into an empty database

1. Create a new empty database. Do not point this at the live Supabase project.
2. From the machine that holds the dump:

```bash
pg_restore --list /var/www/tradeflow/backups/tradeflow-20261221-045309.dump | head
pg_restore --no-owner --no-privileges -d tradeflow_restore_test /var/www/tradeflow/backups/tradeflow-20261221-045309.dump
```

3. Check row counts for `profiles`, `captain_journeys`, `tfc_wallets`, `tfc_ledger`, and `bots`.
4. Drop the temporary database when the check is finished.

## Isolated re-check — 22 Dec 2026

The 21 Dec dump was restored again into ephemeral Postgres 17 on the VPS, then the container was dropped. Production was not modified. `pg_restore --list` still showed 782 entries. After restore: public tables 51, profiles 30, captain_journeys 9, tfc_wallets 30, tfc_ledger 16, bots 240. `pg_restore` exited 1 with role warnings on a blank Postgres image; the core row counts matched the 21 Dec proof. This re-check does not refresh `backup_proof_at`. A newer dump still needs the owner database credential.

Taking a newer dump, or restoring onto production, needs the owner. This document does not restore over live.
