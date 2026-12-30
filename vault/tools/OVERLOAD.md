# Mac overload: what the overwatch does

Josh, 2026-12-27: "add the ability to stop these in the future. when the mac starts showing any signs of overloading, the overwatch should determine the issue, find a solution, and implement it."

This is a standing instruction. The overwatch acts without asking and reports afterwards what it found and did.

## Signs

- `node vault/tools/overwatch-check.mjs` prints `NEEDS: OVERLOAD ...` (5 min load above 25, 1 min load above 40, or swap above 12 GB).
- `vault/build/heartbeat.jsonl`: `load1` climbing over several lines, `avail_mb` under 3000, `swap_mb` climbing fast.
- Checks across lanes failing on tests unrelated to their tickets, `LANE DATABASE DOWN`, `supabase status ... did not finish within 2 min`, checks stopped at their time limit.
- A reset: `MAC RESTARTED` in `vault/build/loop.log`, and a `panic-full-*.panic` file in `/Library/Logs/DiagnosticReports/` ("watchdog timeout: no checkins from watchdogd" means the system was starved).

## Find the cause, in this order

1. Leftover CPU helpers: `ps -Ao pcpu,pid,ppid,etime,command -r | head -20`. Many `node -e ...for(;;)...` lines with parent 1 are load-test helpers left behind when a check was cut off (2026-12-26: twelve of them, load 126).
2. Other leftovers of a check: a `supabase db reset` running over 45 min, a lane web server (`next start -p 30x0`) with parent 1, anything running from a `.claude/worktrees/<T>/` folder that no longer exists.
3. Too much running at once: count the checks in their build or browser-test stretch (`heavy` in the heartbeat, `heavy_slots` and `lanes` in `vault/build/config.json`) and whether a release test (`LOCAL-GATE`) is running too.
4. Memory: `sysctl -n vm.swapusage`, `memory_pressure | tail -1`, and the largest processes (`ps -Ao rss,pid,etime,command -m | head`). Docker's virtual machine holding most of the memory points at the lane databases.
5. Docker disk: mass `ECONNREFUSED` or `PGRST000` failures mean the Docker disk is full of test files (see the overwatch memory note on Docker disk).
6. Something that is not this project (another app, a system job such as Spotlight indexing after a restart).

## Fix, smallest first

1. `node vault/tools/reap-orphans.mjs` (`--dry` shows what it would stop). It stops, by process id, only: leftover CPU helpers with parent 1 older than 3 min, `supabase db reset` older than 45 min, lane web servers with parent 1 older than 90 min, and processes of worktrees that are gone. The overwatch check runs it every time.
2. A leftover of this project's checks that the tool does not know yet: confirm it has no live parent in a running check, stop it by process id (never by name), then add its pattern to `reap-orphans.mjs` so the next one is automatic.
3. Too much at once: set `heavy_slots` to 1, then `lanes` to `[1, 2, 3]`, then `[1, 2]`, in `vault/build/config.json`, each with a dated line in its note. Put it back when load has stayed under 25 for an hour. Hold the next release test until the load is down.
4. Docker disk full: the cleanup in the overwatch memory note (keeps `storage.objects` files).
5. A cause in the code or tests (a test that leaves programs running, a build that needs more memory): file a fix ticket first in `priority` (see `vault/handoff/new-build/HANDOFF.md`), and apply a stopgap in the tooling when there is one.
6. Retry tickets that lost a try or were set aside because of the overload: `node scripts/loop.mjs --retry <T>`.

## Compressed pages (2026-12-30: the cause of the panics of 12-24, 12-27 and 12-29)

- Every panic report says `Compressor Info: 100% of compressed pages limit (BAD)`. Now: `sysctl vm.compressor_segment_pages_compressed` against `..._limit` (26.8 million).
- Cause found: Playwright traces filmed WebKit (iPad and phone tests); each filmed frame left an `IOSurface` in the kernel for hours after the run. `app/playwright.config.ts` turns the filming off for WebKit. `ioclasscount IOSurface` should stay flat over a browser-test run.
- If it climbs again: write `vault/build/STOP` (no new starts), find what raises `ioclasscount IOSurface`, fix that, then remove STOP. A Mac restart empties what has leaked, and that is Josh's (login screen). It can also clear without one: on 2026-12-30 between 09:57:38Z and 09:58:38Z it went from 86% to 2% (IOSurface 48,417 to 116, swap 6.4 to 1.3 GB) with the Mac, Docker and the loop still up. What released it was not found.

## Not allowed, overload or not

- Stopping anything by name, or anything that is not this project's: the Command Center app (`/Users/josh/command-center`, port 3000) and its services, other apps, Docker itself, the Claude app.
- Restarting or reinstalling the loop service, restarting the Mac, running `loop.mjs` with anything but `--plan` or `--retry`.
- Weakening or skipping a test, raising a budget or a time limit to pass.
- Changing Mac settings (login, sleep, security). Those are Josh's.

If the cause is outside this project and nothing above helps, tell Josh what is using the Mac and what was tried.
