# TRADEFLOW_MEMBER_SALT rotation plan

Owner sets the value. This note does not set it and does not print the current fallback.

## Where it is used

- Password hash: `server/memberStore.mjs` `hashPassword`, scrypt over the salt plus email.
- Fallback when the env var is empty: `server/memberStore.mjs` line 10. The fallback string is not repeated here.
- Member JWT HMAC does not use this salt. Tokens use `TRADEFLOW_CAPTAIN_PASSWORD` in `memberSecret`.

## What breaks if the value changes

Existing `members.json` password hashes were computed with the salt that was active at register or password change. A new salt makes those hashes fail. Email login then returns invalid credentials until each hash is rewritten.

Existing member tokens keep working, because they are not signed with the salt.

Supabase Auth passwords are separate. A salt change does not rewrite Supabase hashes.

## Production flag

If `NODE_ENV=production` and the env var is missing or still the code fallback, API startup logs `member_salt_not_set` with state `missing` or `default` only. `/api/readiness` sets `gates.member_salt` to that state and adds `member_salt` to `blocked_gates`. The salt value is not logged.

## Rotation steps (owner)

1. Owner sets `TRADEFLOW_MEMBER_SALT` in VPS `.env.production` to a new long random value. Do not commit it.
2. Preferred migration: on next successful login, if the old hash matches, rewrite the hash with the new salt. That needs a code change the owner approves before the env value changes. Until that dual-check exists, changing the salt locks email login for every file account.
3. Forced reset alternative: owner-approved password reset for each live account after the new salt is set. Do not do this without the owner.
4. Restart `tradeflow-api` after the env change.
5. Confirm readiness `member_salt` is `set` and `member_salt` is gone from `blocked_gates`.
6. Test with owner-controlled accounts only. Do not print hashes.

## Rollback

Restore the previous env value and restart the API. Hashes written with the new salt will fail until the old salt is restored or those passwords are reset.

## Test accounts

Use owner-controlled test accounts only. Do not rotate against live member passwords from this workspace.
