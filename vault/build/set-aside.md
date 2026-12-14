# Set-aside tickets

Tickets set aside after a failed try. A failed try is assessed and retried on Fable; a ticket is set aside only when its assessment says it needs a fact nobody in the repo can supply or a design decision only Josh can make (needs Josh), or after its third failed try (for overwatch: fix the blocker and retry). Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2158 · Fix: Projects, the editor and the field pages show a loading screen at once while the server reads
- When: 2026-12-14T18:56:51Z
- Reason: check red after merging newer develop (try 4 (retried), claude-fable-5-2; earlier: check red after merging newer develop; for overwatch: fix the blocker and retry)
- For: for overwatch: fix the blocker and retry
- Assessment (needs a fact or a design decision only Josh has?): no · vault/plans/EZD-2158.md, Attempt 4
- Branch: t/EZD-2158 · worktree: .claude/worktrees/EZD-2158
- Last output:
```
will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
EZD-423 editor route compressed JavaScript: 475523 bytes
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
EZD-2080 editor route compressed download: 475523 bytes
EZD-2157 Projects page: 220861 JavaScript and CSS + 65904 HTML bytes
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  ✘   495 [desktop] › e2e/net-guard.spec.ts:14:7 › EZD-021 net guard in browser tests › EZD-021 T14 (a) a page request to a live host fails the test (122ms)
  ✘   496 [desktop] › e2e/net-guard.spec.ts:22:9 › EZD-021 net guard in browser tests › server log › EZD-021 T14 (b) a line in the server guard log fails the test (12ms)
  ✘   498 [desktop] › e2e/net-guard.spec.ts:40:7 › EZD-159 net guard blocks page WebSockets › EZD-159 T7 a page WebSocket to a live host fails the test (214ms)
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
(node:29524) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
  ✘   694 [desktop] › e2e/render-angle.spec.ts:266:7 › EZD-1106 Render Step 1: angle › Model view: orbit, then Use this angle; Current 3D camera: Use once 3D has a camera (6.2s)
(node:29523) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
  -  1016 [desktop] › e2e/style-split-screens.spec.ts:102:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  1017
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-2158 | 2026-12-14T14:05:20Z | 2026-12-14T14:31:43Z | josh | check red after merging newer develop (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2149 | 2026-12-12T17:57:20Z | 2026-12-12T18:17:54Z | josh | check red after merging newer develop (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2138 | 2026-12-12T16:08:59Z | 2026-12-12T16:17:59Z | josh | check red after merging newer develop (try 4 (retried), claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2138 | 2026-12-12T09:45:19Z | 2026-12-12T09:48:58Z | josh | check still red after 2 fix rounds (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-611b | 2026-12-02T06:37:05Z | 2026-12-02T06:55:05Z | overwatch | develop kept moving: 3 merge rounds (try 3 of 3, claude-fable-5-2; earlier: develop kept moving: 3 merge rounds; for overwatch: fix the blocker and retry) |
| EZD-738 | 2026-12-01T20:11:27Z | 2026-12-01T20:29:25Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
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
