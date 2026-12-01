# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-738 · Plumbing, mechanical and tile sheets
- When: 2026-12-01T20:11:27Z
- Reason: check red after merging newer develop (first try: check red after merging newer develop)
- Branch: t/EZD-738 · worktree: .claude/worktrees/EZD-738
- Last output:
```
s look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  757 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  758 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
  ✘  764 [ipad-landscape] › e2e/ezd-1980-ipad-touch-targets.spec.ts:278:7 › EZD-1980 touch targets of at least 44 px on iPad › EZD-1980 Cabinets tool: the library panel controls are at least 44 px @ipad (2.8s)
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
  -  799 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  800 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  801 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  837 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [ipad-landscape] › e2e/ezd-1980-ipad-touch-targets.spec.ts:278:7 › EZD-1980 touch targets of at least 44 px on iPad › EZD-1980 Cabinets tool: the library panel controls are at least 44 px @ipad 
    Error: touch targets
    expect(received).toEqual(expected) // deep equality
    - Expected  - 1
    + Received  + 5
    - Array []
    +
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-2051 | 2026-12-01T19:53:03Z | 2026-12-01T19:59:14Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after a review fix) |
| EZD-801 | 2026-12-01T18:50:35Z | 2026-12-01T18:59:35Z | overwatch | check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.) |
| EZD-611b | 2026-12-01T18:11:09Z | 2026-12-01T18:29:29Z | overwatch | review still failing after 2 fix rounds (first try: check red after a review fix) |
| EZD-722 | 2026-12-01T17:38:57Z | 2026-12-01T18:00:15Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2052 | 2026-12-01T16:26:13Z | 2026-12-01T16:29:24Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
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
