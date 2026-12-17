# Needs from Josh

Things no agent can produce. Copied from `tickets/README.md`; when an item arrives, note it in `questions/QUESTIONS.md` (Q-0003 for accounts) and the orchestrator unblocks the tickets that wait on it.

Phase 0 passes on the local Supabase and the stub email provider. Only EZD-003 and the cloud steps of EZD-004 and EZD-008 wait for accounts and keys.

## Josh's to-do list (kept current by the orchestrator; newest status 2026-10-23)

**2026-12-17:** Josh delegated every decision waiting on him to Claude (vault/spec/decisions/process.md). What stays here is only what needs his accounts, keys, money, devices or real job files.

Every session that tells Josh he must do something adds it here, and ticks it off when he confirms it is done. The tables below are the full record.

**Before the Phase 0 gate (the preview sign-in needs these)**
- [x] Say yes or no to the install fix (yes, 2026-10-20): the GitHub Actions package install fails (pnpm minimum-release-age policy), so the dev migrations workflow never ran and CI will likely fail on the Phase 0 PR.
- [x] GitHub: `main` ruleset requires the check `gate` (done and verified 2026-10-20).
- [x] (Josh 2026-10-20: set up with another session's walkthrough; assumed right) Supabase: confirm `ezdraft-dev` exists in EZ Binder's organization and that the GitHub `dev` secret `SUPABASE_DEV_DB_URL` (added 2026-10-12) points to it; if unsure, recreate per docs/runbook.md "Supabase cloud projects" steps 1–5.
- [x] Dev migrations ran on `develop` (2026-10-21, run 39524122587, 20 migrations).
- [x] (2026-10-21: hooks, sign-in settings and templates done; API gate secret done 2026-10-21; all of this item done) Supabase `ezdraft-dev` (real name `ez-draft`, org Iron Frame): Custom Access Token hook and Before User Created hook on (runbook steps 9 and Sign-in 5); API gate secret (runbook step 10; the orchestrator runs the generate command, you paste); sign-in settings (runbook Sign-in steps 1–4, 6).
- [x] (done 2026-10-21) Tenant 1: paste supabase/bootstrap/tenant-1.sql into the `ezdraft-dev` SQL Editor with your email (runbook "Tenant 1 setup").
- [x] (done 2026-10-21: six Preview variables) Vercel Preview keys for the dev project (EZD-023b's setup).
- [x] Answer Q-0175 and sections 1–4 of vault/questions/phase-00-for-josh.md (2026-10-20: Q-0175 (b), rest confirmed).
- [x] Q-0241: captcha service = Cloudflare Turnstile (2026-10-21).
- [x] NOW (Q-0270 (a), 2026-10-24), not before launch: create a Cloudflare Turnstile widget for ezdraft.ezcontractorbinder.com (a free Cloudflare account; the domain stays at Spaceship, no DNS move) and give the site key and secret (EZD-034; they go in Vercel and Supabase, never in chat or the repo). Then run the EZD-034 hand check on the dev site from the runbook (Q-0243 (c): tests keep the captcha off, so this is the only proof that a request without the check is refused). **Done 2026-10-27:** captcha hand check PASS; live sign-in with the widget works (code and link, after the Turnstile secret and the ezdraft-dev Site URL were fixed).
- [x] (done 2026-10-21; run 39524122587 applied 20 migrations) Fix the GitHub `dev` secret `SUPABASE_DEV_DB_URL`: the dev migrations run (39523407556) failed with "failed to parse connection string"; paste the Session pooler string with the password filled in and no brackets, then tell the orchestrator to re-run it.
- [x] (done 2026-10-24: Site URL https://ezdraft.ezcontractorbinder.com; redirects for the live site and the develop preview) Supabase `ezdraft-dev` Site URL and redirect list (runbook Sign-in step 1), once the Phase 0 PR has a preview address.
- [x] Answer phase-00-for-josh.md of 2026-10-23 (Q-0243 (c); Q-0239, Q-0240, Q-0242, Q-0244 to Q-0246, Q-0248 confirmed; wording 98 to 107 approved; L-020, L-021 ratified).
- [x] (confirmed 2026-10-23, wording 108 to 113 approved) Confirm or override the agent answers in the 2026-10-23 evening phase-00-for-josh.md section 2 (Q-0247, Q-0251, Q-0252, Q-0253).
- [x] Confirm or revert the fix-mode changes (confirmed 2026-10-20) Q-0218 (spec restructure, re-cut, reading map), Q-0221 (gate phase tests), Q-0233 (launcher waits instead of stopping).

**Hand checks waiting on you (Q-0268 sweep item 50, 2026-10-24)**
- [ ] Install EZ Draft as an app on your phone and on the Surface from https://ezdraft.ezcontractorbinder.com (EZD-013 field check): it opens full screen with the EZ Draft icon. **2026-10-27:** iPhone PASS; Surface on hold (Josh).
- [x] Live email check (EZD-008b, AC-EZD-008b-1): the orchestrator walks you through `scripts/email/send-test.mjs` (runbook `## Email (EZD-008)`); a real email arrives. **Done 2026-10-27:** send-test delivered; sign-in emails land in the inbox from `EZ Draft <no-reply@ezcontractorbinder.com>`, SPF, DKIM and DMARC PASS; Supabase SMTP through Resend tested (step 6). Old key deleted; the key in Resend and Vercel is now `ezdraft-production-2` (docs fix EZD-243).
- [x] EZD-028 spike PDF: open the generated PDF and measure the test line; it should measure 3.00 in on paper. **Done 2026-10-27:** printed at 100% the line measures exactly 3.00 in.
- [x] EZD-023e settings list: go through the release settings list in docs/runbook.md `## Environments and releases (EZD-023)` with the orchestrator and tick what exists. **Done 2026-10-27:** rulesets main (0 approvals per Q-0261, gate check), develop and phase tags, environments dev and release checked by the orchestrator (read-only API); dev admin bypass turned off by Josh; Actions settings and Secret Protection with push protection set by Josh (not readable by the agent account).

- [ ] Backblaze B2 account and bucket (Q-0275 (a)): the backup behaviours are proven once it exists.

- [ ] Flagged, waiting on Supabase (Q-0274 (a)): sign-in warning EZD-141 is fixed when Supabase releases the fix for https://github.com/supabase/auth/issues/2852 (still open 2026-10-24). Checked at every phase wrap.

**Before Phase 3**
- [x] (done 2026-10-24 on your Windows machine, Q-0263; verdict go) Drawing-speed run on your Surface over the office network (EZD-027 spike; architecture checkpoint; Surface, not iPad, per Q-0053 and Q-0088). The orchestrator starts the test page and gives you the link; Phase 2 cannot start until it is done.

**Later (not blocking now)**
- [x] Q-0237: payment provider, plans and prices for charging other companies (before phase 53). Answered by Josh 2026-10-28 (Stripe; QUESTIONS-answered.md); ticked 2026-12-17.
- [x] Q-0089: storage limits (tabled). Answered by Josh 2026-10-28 (QUESTIONS-answered.md); ticked 2026-12-17.
- [ ] Accounts and keys: Claude API key, image-model API keys, Sentry, backup bucket at a second provider.
- [ ] Terms of service text (EZD-1707 ships placeholder text until then). Delegated to Claude 2026-12-17 for a draft; a lawyer's read before charging other companies is still Josh's.
- [ ] Sample files: a real Polycam export (DXF + GLB), a vector PDF plan, a scanned PDF plan, a supplier kitchen PDF, 2–3 architect DXFs plus a later revision of one, a supplier 2020 sample, a few job photos.
- [ ] A hand load calc for one house and a hand material count for one kitchen; a past kitchen's cabinet order; a real vendor cabinet line.
- [ ] Render trial live run (5 room images, provider keys, spending cap); the GPU machine and model for the local render worker.
- [ ] Each code rule checked against the adopted code text (Q-0001, EZD-1710). Delegated to Claude 2026-12-17 (calc-auditor pass against the code text it can read); Josh's own spot check stays useful.
- [ ] At launch (Q-0264): Vercel Production now uses the **dev** database (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_API_GATE_SECRET, SUPABASE_SECRET_KEY set to ezdraft-dev values on 2026-10-24) and "Auto-assign Custom Production Domains" is on, so each phase merge goes live. Before the first real release: replace those four with the production project values and decide whether auto-assign stays on.
- [ ] Before-launch checklist (EZD-003 stays blocked until then). Josh 2026-10-21: "should be complete"; to verify at the next run (EZD-003 Step 6: T8 needs the first real release).

| Item | Needed by | Without it |
| --- | --- | --- |
| Accounts and keys: GitHub repository with Actions for CI, Vercel, Supabase (dev and prod), DNS for the subdomain, email provider, Claude API key, image-model API keys, Sentry, a storage bucket at a second provider for backups | EZD-002, EZD-003, EZD-004, EZD-008, EZD-1103 | EZD-003, the cloud part of EZD-004 and live email in EZD-008 wait. EZD-1103 and every AI ticket do not wait: they are built and tested on the stub providers from EZD-021 |
| A real Polycam export (layered DXF + GLB) from one job | EZD-016, EZD-302, EZD-303 | Detection is built against a synthetic file and may miss real layer names |
| One vector PDF plan, one scanned PDF plan, one supplier kitchen vector PDF | EZD-304, EZD-305, EZD-915 | Built against synthetic files |
| 2–3 architect DXFs | EZD-029, EZD-901, EZD-1702 | The benchmark uses a generated DXF |
| Supplier 2020 sample (DXF + order report) | EZD-916, EZD-918 | Built against the synthetic report committed in EZD-916; re-checked with the real sample |
| A hand load calc for one sample house, and a hand material count for one kitchen | EZD-607, EZD-1611 | Engines are tested only against textbook examples |
| A past kitchen's cabinet order | Phase 4 field check | Field check waits |
| EZ Binder side of the contract (EZD-019): job, customer and user endpoints, shared sign-on, webhook receiver, mark CO approved, model viewer, field pack tab | Field checks of Phases 1, 10, 13, 14 | EZ Draft runs against the stub |
| Surface, iPhone, keyboard-mode laser | Field checks | Automated tests use device emulation and typed keystrokes |
| The GPU machine for the local render worker, and the choice of model to run on it | EZD-1104 follow-up | The worker runs its stub runner; renders use the cloud API |
| Mockups for screens that had none: supplied Oct 11, 2026 (S01b, S15a–S15h, S17c, S19–S22 in `vault/mockups`) | EZD-118, EZD-122, EZD-123, EZD-1013, EZD-1413, EZD-1420, EZD-1613 and the settings tickets | Done |
| Docker Desktop on the Mac build machine (the local Supabase used by agent test runs needs it) | EZD-004, EZD-006, EZD-016 | No local database; agent test runs cannot start |
| Each code rule checked against the adopted code text, with 9th Edition section numbers | EZD-1710 | Rules are built from the tables in Calculations; their warnings carry the “not yet verified” tag |
| Answer to R26 R2: which money numbers Crew and Foreman may see | EZD-133 | Answered: two permissions, See company costs and See sell prices (R26 R2) |
| Terms of service text | EZD-1707 | The page ships with placeholder text |
| A real vendor cabinet line | EZD-401, EZD-408 | The generic seed line is used |
| Mockup exports of the 36 Studio boards in the vault | Every screen ticket | Done |

**Added at Phase 0 planning (Oct 11, 2026).** Status of the account row above: Docker Desktop installed; Vercel, Supabase and Resend accounts exist, shared with EZ Binder (Q-0003). Still to come: Claude API key, image-model API keys, Sentry, backup bucket at a second provider. The GitHub repository exists (`IronFrame414/EZ-Draft`, public). DNS record and Vercel domain: done (Q-0123, Oct 18, 2026).

| Item | Needed by | Without it |
| --- | --- | --- |
| A few job photos (how they are handled in a public repo: Q-0065) | EZD-016b | Photo tests use synthetic images |
| A revised version of one of the architect DXFs (same drawing, a later revision) | EZD-016b, 08 Import and export (revised architect DXF) | Revision compare is tested on a synthetic pair |
| Render trial live run: 5 room images and instructions (Q-0082, Q-0083), keys for the three image providers (Q-0076), a spending cap typed at the run, and the next-day billed totals | EZD-031 field check, R21 provider pick (Q-0016) | The spike closes on the stub run; the provider pick waits |
| EZD-027 drawing-speed run: DONE 2026-10-24 on Josh's Windows machine, verdict go (Q-0263) | — | — |
| One-time install on the build PC: Playwright browsers `pnpm exec playwright install chromium webkit` (agents can run it once Josh approves) | EZD-007, EZD-016a | Browser tests cannot run |
| Docker Desktop running whenever a build session runs | EZD-004 onward | Every check fails at the database step |
| Vercel Ignored Build Step: DONE 2026-10-19; command replaced and DONE 2026-10-27 (Josh: "vercel updated"), the one in docs/runbook.md `## Vercel and the subdomain (EZD-003)` step 2 (EZD-149; Q-0284 (a)) | — | — |
| Vercel "Auto-assign Custom Production Domains": DONE 2026-10-19, off (Settings → Environments → Production → Branch Tracking; EZD-003 Step 5.2; Q-0123). Never turn it back on. ENABLE_EXPERIMENTAL_COREPACK=1 also added for Production and Preview (EZD-003 Step 5.3). | — | — |
| Database API gate secret (Q-0087): generate one secret and store it in each cloud Supabase project and in Vercel, per the EZD-006 runbook step | EZD-006 cloud setup, first release | The cloud app refuses all data requests (fails closed) |
| GitHub `main` ruleset: add "Require status checks to pass" with the check `gate` (Settings → Rules → Rulesets → the `main` ruleset; PROCESS.md section 12; Q-0144) | Phase 0 PR (EZD-002 CI must block a red merge) | A red CI run would not block the merge into `main` |
| Supabase cloud dev project and secret (EZD-004c; docs/runbook.md "Supabase cloud projects (EZD-004)" items 1–6): (1) create `ezdraft-dev` in EZ Binder's Supabase organization, East US (North Virginia), never one of EZ Binder's projects, no `ezdraft-prod` yet; (2) new password, letters and digits only, 20+ characters, used nowhere else, made-up data only; (3) tell the orchestrator the project's Postgres version (Project Settings → Infrastructure); (4) GitHub Settings → Environments → New environment `dev`, deployment branch `develop` only, admin bypass off; (5) then in `dev` add environment secret `SUPABASE_DEV_DB_URL` = the Session pooler connection string with the password filled in (never a repository secret); (6) after the Phase 0 merge: Actions → Supabase dev migrations → Run workflow on `develop`; a green run noting "SUPABASE_DEV_DB_URL not set" means step 5 is not done | EZD-004c field check O1 (AC-EZD-004c-3), preview deploys on the dev database (EZD-023b) | The workflow runs green and changes nothing; the cloud dev database stays empty |
| Tenant 1 setup in the cloud (EZD-005b; docs/runbook.md "Tenant 1 setup (EZD-005)" steps 1–8). Dev (`ezdraft-dev`), once: (1) wait for the "Supabase dev migrations" workflow to run green on `develop` after this setup reached `develop` (or Actions → Supabase dev migrations → Run workflow, branch `develop`); (2) open `supabase/bootstrap/tenant-1.sql` on GitHub and copy all of it; (3) in Supabase open `ezdraft-dev`, SQL Editor, New query, paste; (4) replace `PASTE-YOUR-EMAIL-HERE` with the email you sign in with, keep the quote marks; (5) press Run: "Success" or `ezd_bootstrap_done` = done, `ezd_bootstrap_email_missing` = fix the email and run again, `ezd_bootstrap_already_done` = already set up, nothing changed; (6) never paste the edited text into chat, a ticket or the repo. Production (`ezdraft-prod`), nothing to paste: (7) at launch add the secret `TENANT1_OWNER_EMAIL` in the GitHub environment `release`; the first real release creates Worth Properties and your owner account (skipped if company 1 exists); do not paste the file into production; (8) after that first release delete `TENANT1_OWNER_EMAIL`; until then every release summary shows `owner_email_secret_unused` | Sign-in on the dev database (EZD-007 field check, previews); EZD-023b first production release | The dev database has no company and no owner, so nobody can sign in on a preview |
| Sign-in setup in each cloud Supabase project (EZD-007a; docs/runbook.md "Sign-in (EZD-007)" steps 1–6), `ezdraft-dev` now, `ezdraft-prod` at launch. Step 5 first and before any real data: Authentication → Hooks → "Before User Created" → Postgres function `private.auth_before_user_created`, enabled (security-reviewer, EZD-007a review item 8) | EZD-007 field check, previews, first production release | Until step 5 is on, anyone with that project's public key can create a sign-in account for any email; until steps 1–4 are on, that project uses Supabase's default sign-in email, link times and session lengths |
| unit-steps.mjs worktree leaves `app/node_modules` missing in a new worktree (EZD-188: first gate failed with `next: command not found`; fixed by hand with `pnpm install --frozen-lockfile` in the worktree); the fix is in scripts/unit-steps.mjs, a tooling edit that needs a patch (rule 17) | Every ticket build | The first gate of a new worktree fails until someone installs |
