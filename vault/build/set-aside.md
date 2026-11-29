# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-721 · Export menu
- When: 2026-11-29T11:22:25Z
- Reason: check still red after 2 fix rounds (first try: check still red after 2 fix rounds)
- Branch: t/EZD-721 · worktree: .claude/worktrees/EZD-721
- Last output:
```
opment" | "production" | "test"; }' and '{ [s: string]: T; }'.
test-harness/net-guard/net-guard.test.ts(192,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(199,3): error TS2859: Excessive complexity comparing types '() => Promise<void>' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(231,1): error TS2859: Excessive complexity comparing types '() => void' and 'SuiteFactory<OverrideExtraContext>'.
test-harness/net-guard/net-guard.test.ts(233,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(243,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(305,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(357,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(385,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/net-guard.test.ts(398,3): error TS2859: Excessive complexity comparing types '() => Promise<void>' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/probes/live-ai.probe.ts(9,1): error TS2859: Excessive complexity comparing types '() => void' and 'SuiteFactory<OverrideExtraContext>'.
test-harness/net-guard/probes/live-ai.probe.ts(10,3): error TS2859: Excessive complexity comparing types '() => Promise<void>' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/probes/live-ai.probe.ts(16,11): error TS2859: Excessive complexity comparing types '() => undefined' and '(reason: any) => TResult | PromiseLike<TResult>'.
test-harness/net-guard/probes/live-ai.probe.ts(27,13): error TS2859: Excessive complexity comparing types '() => undefined' and '(reason: any) => TResult | PromiseLike<TResult>'.
test-harness/net-guard/probes/live-hosts.probe.ts(15,1): error TS2859: Excessive complexity comparing types '() => void' and 'SuiteFactory<OverrideExtraContext>'.
test-harness/net-guard/probes/live-hosts.probe.ts(16,3): error TS2859: Excessive complexity comparing types '() => Promise<void>' and 'TestFunction<ExtraContext>'.
test-harness/net-guard/probes/live-sockets.probe.ts(7,1): error TS2859: Excessive c
```

## EZD-1917 · RCP drawing: one file per ceiling item kind
- When: 2026-11-29T12:00:29Z
- Reason: check red after merging newer develop (first try: check red after a review fix)
- Branch: t/EZD-1917 · worktree: .claude/worktrees/EZD-1917
- Last output:
```
est.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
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
SentryPropagator: I
```

## EZD-727 · Submittal profile enforcement at issue
- When: 2026-11-29T13:55:13Z
- Reason: regenerating app/src/server/db/database.types.ts after the merge failed (db:up) (first try: check red after merging newer develop)
- Branch: t/EZD-727 · worktree: .claude/worktrees/EZD-727
- Last output:
```
$ node scripts/db/local.mjs up
supabase db reset --local failed (exit 1)
Resetting local database...
Recreating database...
Initialising schema...
error running container: exit 1
Try rerunning the command with --debug to troubleshoot the error.
[ELIFECYCLE] Command failed with exit code 1.

```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-608 | 2026-11-29T02:18:03Z | 2026-11-29T10:44:14Z | josh | BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the inspector needs ~40 office.electrical.load_calc.* keys; +1 key typechecks, +10 fail. Work saved on local branches wip/EZD-608-ui (UI) and wip/EZD-608-core (key-free logic and tests). (first try: check still red after 2 fix rounds) |
| EZD-640 | 2026-11-28T23:07:05Z | 2026-11-29T10:44:14Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1917 | 2026-11-29T02:38:50Z | 2026-11-29T02:59:18Z | overwatch | check red after a review fix (first try: check red after a review fix) |
| EZD-2046 | 2026-11-29T01:57:06Z | 2026-11-29T01:59:43Z | overwatch | builder made no commits (first try: builder made no commits) |
| EZD-2045 | 2026-11-28T17:54:51Z | 2026-11-28T17:59:24Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1921 | 2026-11-28T10:04:15Z | 2026-11-28T10:29:23Z | overwatch | squash merge failed (first try: check red after a review fix) |
| EZD-2014 | 2026-11-28T09:23:32Z | 2026-11-28T09:29:13Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after merging newer develop) |
| EZD-2019 | 2026-11-28T02:52:47Z | 2026-11-28T02:59:32Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
| EZD-2021 | 2026-11-28T01:16:32Z | 2026-11-28T01:29:16Z | overwatch | check red after a review fix (first try: check red after merging newer develop) |
| EZD-2019 | 2026-11-27T23:09:37Z | 2026-11-27T23:29:45Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
| EZD-2019 | 2026-11-27T19:09:41Z | 2026-11-27T19:29:19Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after a review fix) |
| EZD-2030 | 2026-11-27T12:57:50Z | 2026-11-27T12:59:35Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
| EZD-2029 | 2026-11-27T11:03:52Z | 2026-11-27T11:14:41Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2000 | 2026-11-27T04:12:31Z | 2026-11-27T04:29:39Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
