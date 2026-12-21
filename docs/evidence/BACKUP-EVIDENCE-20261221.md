# Backup gate evidence — 2026-12-21

## Dump
- Path: `backups/tradeflow-20261221-045309.dump` (gitignored)
- Size: 362394 bytes
- SHA-256: `7b9f44f0f4801cff85e1e6f404fb35cb4ba1bb4f4364c3e6b83c7acab08d0a87`
- Format: PostgreSQL custom (`-Fc`), schemas `public` + `auth`
- Method: `pg_dump` 17 via VPS `postgres:17` Docker → `aws-0-eu-west-1.pooler.supabase.com` session pooler
- Mode: 600

## List verify
- `pg_restore --list` (Postgres 17 in VPS Docker): 782 TOC entries
- Public tables with data: 51
- Core present: profiles, captain_journeys, tfc_wallets, tfc_ledger, tfc_holds, bots

## Restore proof (isolated — not production)
- Ephemeral `postgres:17` container on VPS
- DB: `tradeflow_restore_test`
- public base tables after restore: 51
- Row counts (aggregates): profiles 30, captain_journeys 9, tfc_wallets 30, tfc_ledger 16, tfc_holds 15, bots 240
- Dropped after proof: YES
- Production Supabase: not touched

## Gate env (set 2026-12-21T06:00:59Z)
- TRADEFLOW_GATE_BACKUP=PASS
- TRADEFLOW_GATE_BACKUP_2026-12-21T06:00:59Z
- TRADEFLOW_GATE_BACKUP_METHOD=manual_pg_dump_fc_pooler_eu_west_1_restore_vps_docker
