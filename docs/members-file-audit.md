# Members file audit

No member records, emails, password hashes, or tokens are in this note.

## Path

Production file: `/var/www/tradeflow/data/members.json`

The directory comes from `TRADEFLOW_DATA_DIR`. Code fallback is `data/members.json` next to the repo root (`server/memberStore.mjs`). Deploy excludes `data/`, so rsync does not replace this file.

## Count at audit

Live file account count: 4. Accounts with a stored Supabase user id: 3. One file account is not linked.

The earlier cleanup brief said 3 accounts. The live file now has 4. This audit does not list them.

## Readers

- `loginMember`, `getMemberProfile`, `getMemberSupabaseUserId`, `memberBank` in `server/memberStore.mjs`
- `POST /api/member/login` and member profile, bank, display-name, and password routes in `server/api.mjs`
- Captain, UPRM, TFC, and bot routes resolve the signed-in email from the member token, then `getMemberSupabaseUserId`
- `server/botSupabase.mjs` maps email to `supabaseUserId` through the same file

## Writers

- `registerMember`, `loginMember` (failed-attempt counters if present), `saveMemberBank`, `saveMemberDisplayName`, `saveMemberOnboarding`, `setMemberPassword`
- `ensureMemberRecordForSupabaseUser` creates or links a file row when a Supabase session is bridged
- `linkMemberSupabase` writes `supabaseUserId` after creating or finding the Supabase auth user
- `bootstrapMembers` on API start

## Source of truth

`members.json` is the live source of truth for email/password login, member JWT email lookup, display name, bank details, and the email-to-`supabaseUserId` map.

It is not a cache and it is not unused legacy.

Supabase also stores auth users and `profiles`. Wallet and journey rows live in Supabase (`v_tfc_wallet`, `tfc_wallets`, `captain_journeys`). Those wallet reads do not open `members.json`.

## Which wins on conflict

- Password login: the file hash wins. A Supabase password change does not update the file hash unless the member password route writes both.
- Display name and bank: the file wins for `/api/member/profile` and `/api/member/bank`.
- Wallet balance and journey state: Supabase wins. UPRM desk and Captain read `v_tfc_wallet`.
- If the file row has no `supabaseUserId`, wallet routes cannot target that member until `linkMemberSupabase` writes the id.

## Split-brain risk

Yes. Auth and bank live in the file. Wallet and journey live in Supabase. A file row without `supabaseUserId`, or a Supabase user with no file row, can sign in on one path and miss wallet data on the other. The bridge in `ensureMemberRecordForSupabaseUser` and `linkMemberSupabase` is what keeps the two sides joined.

## Migration plan (owner approval required)

Do not migrate or rewrite live accounts without owner approval.

1. Keep `members.json` as the login source until every live account has a verified Supabase user id.
2. Add a read-only reconcile: count file rows, count linked ids, count Supabase profiles. No emails in the report.
3. Move bank and display name to Supabase profile columns, with the file as fallback for one release.
4. Switch email login to Supabase Auth, then stop writing password hashes to the file.
5. Archive the file under `docs/archive/` only after login no longer reads it, and keep the archive off the public web root.

Until step 4, leave the live file in place.
