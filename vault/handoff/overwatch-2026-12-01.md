# Overwatch handoff, 2026-12-01 (session 8ef64778 → new overwatch session)

Josh restarted the Mac on 2026-12-01 around 14:40Z (9:40 am ET) and left. The build was paused before the restart.

## State at handoff
- `vault/build/STOP` exists (build paused). Running when Josh restarted, likely cut off: EZD-2054 (lane 1, passed review, final merge gate), EZD-2055 (lane 2, first gate), EZD-611b (lane 4, gate after a review fix). Check whether any of them merged; if not, `node scripts/loop.mjs --retry <T>` after resuming (the loop may also requeue them itself on start).
- `heavy_slots` is 1 (set 2026-12-01T07:00Z under memory strain). After the restart, put it back to 2 (Josh: full speed) and watch `vault/build/heartbeat.jsonl` (load1, swap_mb, avail_mb).
- Queue front (config `priority`): EZD-2055, EZD-2054, EZD-2053 (done), EZD-2052, EZD-2051. Tickets waiting on flaky-test fixes through `depends_on`: EZD-516 and EZD-1713 (on EZD-2052, EZD-2053); EZD-2051 (on EZD-2054, EZD-2055); EZD-2052 and EZD-641 (on EZD-2055).
- Last release: PR #31 merged 2026-12-01T12:00Z (main afdc0476), Vercel deploy succeeded.
- Flaky tests with fix tickets: thumbnail checkpoint (EZD-2050, EZD-2053 merged), no-React-commit pointer tests (EZD-2052), linear-time scrub and sources-bucket T4 (EZD-2054), types-check and restore-drill timeouts (EZD-2055). Watch for new ones: `edge-choice.db.test.ts:294` (2 tickets), `sweep.db.test.ts:99` (2 tickets).

## Josh's overwatch rules (2026-12-01)
1. Auto-compact at 30% (`.claude/settings.local.json` `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` = 30, set).
2. Bypass permissions stay on. Agents may not switch it on themselves; if it is off, tell Josh.
3. Remote Control stays on.
4. A ticket that is not built on the first try gets a second and a third try built with Fable (claude-fable-5-2). Today the loop requeues once with the same builder model (Opus), then sets aside. This needs a loop change: write it as a top-priority loop ticket.
5. Every ticket that does not finish is assessed each time it fails. Write a plan with notes (`vault/plans/<T>.md`, append a dated "Attempt N" section: what failed, the cause if unrelated, what the next builder should do differently) so the next pass is more likely to finish. Where possible the loop should do this itself (write it into the same loop ticket); until then overwatch does it on each tick for each new set-aside or requeue.

## Standing practice from this session
- Quiet mode: on a tick with nothing to do, reply only "."; surface only design/UI questions or things only Josh can do.
- `node vault/tools/overwatch-check.mjs` every 30 min (session cron at :17 and :47).
- A test failing on 3+ unrelated tickets: write a fix ticket (tickets.json, acceptance-criteria.md, plan note, config priority; commit only those files), put it first, and make the tickets it blocks depend on it.
- Release PRs: open when due, `gh pr update-branch` when BEHIND, merge on green with `gh api -X PUT repos/IronFrame414/EZ-Draft/pulls/<n>/merge -f merge_method=merge`, confirm the Vercel deploy and `/api/health` 200.
- Never loosen safeguards (claims, drift wait, recheck); never restart `com.ezdraft.build` or switch accounts without Josh.

## Josh's rule on setting aside (2026-12-01, chat)
"the only things that justify being set aside are issues that cannot be resolved based on the information already at hand and design items that cannot be answered with the available info."
So a ticket that fails on its own code, on a flaky or unrelated test, on load, or on anything an agent can fix or work around is never left set aside: it is assessed, noted, fixed (or its blocker fixed) and retried until it is built. Only a missing fact nobody in the repo can supply, or a design question for Josh, keeps a ticket set aside; those go to Josh.
