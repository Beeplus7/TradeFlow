# TradeFlow backup and restore

Do not restore this dump over the live Supabase project. A restore replaces member, wallet, and journey rows.

## Latest proof

The accepted proof is the 21 Dec 2026 custom-format dump, restored into an ephemeral Postgres 17 database named `tradeflow_restore_test` on the VPS, then dropped. Production was not modified. Details are in `backups/BACKUP-EVIDENCE-20261221.md`.

`/api/readiness` reports `backup_proof_at` and `backup_age_hours`. `backup_age_alert` is true when that proof is older than 24 hours. The alert does not delete or replace live data.

## Restore into an empty database

1. Create a new empty database. Do not point this at the live Supabase project.
2. From the machine that holds the dump:

```bash
pg_restore --list tradeflow-20261221-045309.dump | head
pg_restore --no-owner --no-privileges -d tradeflow_restore_test tradeflow-20261221-045309.dump
```

3. Check row counts for `profiles`, `captain_journeys`, `tfc_wallets`, `tfc_ledger`, and `bots`.
4. Drop the temporary database when the check is finished.

Taking a newer dump, or restoring onto production, needs the owner. This document does not do either.
