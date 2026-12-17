# Decisions from the 2026-12-17 audits (Claude, under Josh's 2026-12-17 delegation)

Josh delegated every waiting decision to Claude on 2026-12-17 (vault/spec/decisions/process.md). Sources: vault/plans/audit-security-2026-12-17.md (N), audit-security-external-2026-12-17.md (X). Plain fixes are tickets EZD-2164 to EZD-2167.

| # | Finding | Decision | Ticket |
| --- | --- | --- | --- |
| N6, X16 | Sign-up emails: two addresses can use up the site cap of 100 a day | 5 a day per address on top of 3 an hour; keep the site cap; fixed line "We can't send another sign-up email right now. Try again tomorrow." | EZD-2165 |
| X17 | A stranger's sign-up kills a prospect's open sign-up | Keep up to 3 open sign-ups per email; Finish on one discards the rest | EZD-2165 |
| N5, X18 | A forwarded client link lets 20 wrong emails an hour block the client's email check | Accept as built (recorded in vault/build/assumptions/EZD-2101.md): the cap is what limits email guessing | none |
| X2 | Hosted Supabase Auth: code length 8, captcha on, verify limit | Josh's dashboard step, before sign-up opens (needs his Supabase login); then a plain ticket drops the 6-digit code branch | after Josh |
| N2, N10, A20 | Accessibility audit: white on amber 2.57:1, white on red 4.33:1, pale text-box outlines | --ez-amber-strong, --ez-red-text; --ez-input-outline on field pack, field measure, client page and sign-in boxes only | EZD-2170 |
| N4 | Countertop delete needs a keyboard | Tablet edit bar (Undo, Redo, Delete) on Countertops, as S03dTablet | EZD-2169 |
| A17 | Field task order is drag only on an iPad | Up and down buttons on touch, as Send to client | EZD-2173 |
| A9 | A client cannot place a pinned comment from the keyboard | Leave for v1, same call as Q-0930 | none |
| N11 (spec) | The uploader is not told when an import is ready | In-app kind "Import ready to review", no email | EZD-2182 |
| N12 (spec) | Pan, Keynote, Callout rail icons differ from the board | Use the board's icons | EZD-2183 |
| N13 (spec) | No late-backup pill | Late = older than twice its schedule; amber "Older than its schedule" | EZD-2184 |
| N14 (spec) | Markup cannot be made offline | Build through the existing outbox, low priority (last in the build order) | EZD-2185 |
| N15 (spec) | Selections PDF item not disabled ahead of the press | Accept as built: the route and Storage refuse | none |
| G14 (spec) | 923 old acceptance criteria named in no test | Not ticketed: tooling report only; product behaviour is covered by the gate's tests | none |
