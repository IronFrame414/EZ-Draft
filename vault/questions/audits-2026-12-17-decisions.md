# Decisions from the 2026-12-17 audits (Claude, under Josh's 2026-12-17 delegation)

Josh delegated every waiting decision to Claude on 2026-12-17 (vault/spec/decisions/process.md). Sources: vault/plans/audit-security-2026-12-17.md (N), audit-security-external-2026-12-17.md (X). Plain fixes are tickets EZD-2164 to EZD-2167.

| # | Finding | Decision | Ticket |
| --- | --- | --- | --- |
| N6, X16 | Sign-up emails: two addresses can use up the site cap of 100 a day | 5 a day per address on top of 3 an hour; keep the site cap; fixed line "We can't send another sign-up email right now. Try again tomorrow." | EZD-2165 |
| X17 | A stranger's sign-up kills a prospect's open sign-up | Keep up to 3 open sign-ups per email; Finish on one discards the rest | EZD-2165 |
| N5, X18 | A forwarded client link lets 20 wrong emails an hour block the client's email check | Accept as built (recorded in vault/build/assumptions/EZD-2101.md): the cap is what limits email guessing | none |
| X2 | Hosted Supabase Auth: code length 8, captcha on, verify limit | Josh's dashboard step, before sign-up opens (needs his Supabase login); then a plain ticket drops the 6-digit code branch | after Josh |
