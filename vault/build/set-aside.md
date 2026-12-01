# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-641 · Scope of work match check
- When: 2026-12-01T02:08:56Z
- Reason: check red after merging newer develop (first try: check still red after 2 fix rounds)
- Branch: t/EZD-641 · worktree: .claude/worktrees/EZD-641
- Last output:
```
request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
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
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping inj
```

## EZD-1713 · Onboarding a new company
- When: 2026-12-01T02:14:36Z
- Reason: check red after merging newer develop (first try: check still red after 2 fix rounds)
- Branch: t/EZD-1713 · worktree: .claude/worktrees/EZD-1713
- Last output:
```
AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  669 [desktop] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  762 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  763 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
  -  802 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  803 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  804 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  839 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [desktop] › e2e/plan-thumbnail-capture.spec.ts:138:7 › EZD-224b plan thumbnail capture › EZD-224b T-B1 a benchmark checkpoint saves one 440 x 256 WebP with one extra frame 
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: true
    Received: false
    Call Log:
    - Timeout 10000ms exceeded while waiting on the predicate
      85 |       { intervals: [100], time
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-608 | 2026-11-29T02:18:03Z | 2026-11-29T10:44:14Z | josh | BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the inspector needs ~40 office.electrical.load_calc.* keys; +1 key typechecks, +10 fail. Work saved on local branches wip/EZD-608-ui (UI) and wip/EZD-608-core (key-free logic and tests). (first try: check still red after 2 fix rounds) |
| EZD-640 | 2026-11-28T23:07:05Z | 2026-11-29T10:44:14Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1917 | 2026-11-29T02:38:50Z | 2026-11-29T02:59:18Z | overwatch | check red after a review fix (first try: check red after a review fix) |
| EZD-2046 | 2026-11-29T01:57:06Z | 2026-11-29T01:59:43Z | overwatch | builder made no commits (first try: builder made no commits) |
| EZD-2045 | 2026-11-28T17:54:51Z | 2026-11-28T17:59:24Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1921 | 2026-11-28T10:04:15Z | 2026-11-28T10:29:23Z | overwatch | squash merge failed (first try: check red after a review fix) |
| EZD-2014 | 2026-11-28T09:23:32Z | 2026-11-28T09:29:13Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after merging newer develop) |
| EZD-2019 | 2026-11-28T02:52:47Z | 2026-11-28T02:59:32Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
