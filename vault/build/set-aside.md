# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2052 · Fix: the "no React commit" pointer tests stop catching one stray late commit when the Mac is busy
- When: 2026-12-01T16:26:13Z
- Reason: check red after merging newer develop (first try: check red after merging newer develop)
- Branch: t/EZD-2052 · worktree: .claude/worktrees/EZD-2052
- Last output:
```
l change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T19 a reply that does not parse is billed when usage came back, and free when it did not
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T19 a reply that does not parse is billed when usage came back, and free when it did not
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T22 a failed usage write is reported and the answer stands
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/server/jobs/handlers/p
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-641 | 2026-12-01T13:22:17Z | 2026-12-01T13:30:14Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-2052 | 2026-12-01T12:34:43Z | 2026-12-01T13:00:14Z | josh | check still red after 2 fix rounds (first try: check red after merging newer develop) |
| EZD-2051 | 2026-12-01T12:00:34Z | 2026-12-01T12:30:32Z | josh | check still red after 2 fix rounds (first try: check red after a review fix) |
| EZD-611b | 2026-12-01T10:14:28Z | 2026-12-01T10:15:31Z | josh | check red after a review fix (first try: check red after a review fix) |
| EZD-2051 | 2026-12-01T05:56:45Z | 2026-12-01T06:00:22Z | josh | check red after a review fix (first try: check red after a review fix) |
| EZD-516 | 2026-12-01T04:46:14Z | 2026-12-01T05:00:20Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1713 | 2026-12-01T02:14:36Z | 2026-12-01T02:30:21Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-641 | 2026-12-01T02:08:56Z | 2026-12-01T02:30:21Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-2049 | 2026-12-01T01:15:49Z | 2026-12-01T01:30:42Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-1713 | 2026-11-30T07:42:34Z | 2026-11-30T22:32:56Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-738 | 2026-11-30T19:54:11Z | 2026-11-30T22:26:21Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-801 | 2026-11-30T19:20:01Z | 2026-11-30T22:26:21Z | josh | check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.) |
| EZD-2049 | 2026-11-30T14:45:57Z | 2026-11-30T22:26:21Z | josh | check still red after 2 fix rounds (first try: check still red after 2 fix rounds) |
| EZD-721 | 2026-11-30T15:02:39Z | 2026-11-30T22:26:21Z | josh | check still red after 2 fix rounds (first try: check still red after 2 fix rounds) |
| EZD-641 | 2026-11-30T13:28:39Z | 2026-11-30T22:26:21Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-516 | 2026-11-30T13:09:38Z | 2026-11-30T22:26:21Z | josh | check still red after 2 fix rounds (first try: check red after merging newer develop) |
| EZD-727 | 2026-11-29T23:36:01Z | 2026-11-30T11:24:33Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-727 | 2026-11-29T13:55:13Z | 2026-11-29T22:02:56Z | josh | regenerating app/src/server/db/database.types.ts after the merge failed (db:up) (first try: check red after merging newer develop) |
| EZD-721 | 2026-11-29T11:22:25Z | 2026-11-29T22:02:56Z | josh | check still red after 2 fix rounds (first try: check still red after 2 fix rounds) |
| EZD-1917 | 2026-11-29T12:00:29Z | 2026-11-29T22:02:56Z | josh | check red after merging newer develop (first try: check red after a review fix) |
