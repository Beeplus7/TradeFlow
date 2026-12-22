# Isolated restore re-check — 22 Dec 2026

- Dump: `/var/www/tradeflow/backups/tradeflow-20261221-045309.dump`
- Target: ephemeral `postgres:17` container on the VPS, database `tradeflow_restore_test`
- Production Supabase: not touched
- `pg_restore --list` lines: 782
- `pg_restore` exit: 1 (role warnings on a blank image)
- public tables: 51
- profiles: 30
- captain_journeys: 9
- tfc_wallets: 30
- tfc_ledger: 16
- bots: 240
- Container dropped: yes
- `backup_proof_at` not refreshed by this re-check
