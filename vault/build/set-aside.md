# Set-aside tickets

Tickets set aside after a failed try. A failed try is assessed and retried on Fable; a ticket is set aside only when its assessment says it needs a fact nobody in the repo can supply or a design decision only Josh can make (needs Josh), or after its third failed try (for overwatch: fix the blocker and retry). Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-3038a · Original layout: stored state, freeze and reopen on the server
- When: 2026-12-24T07:40:36Z
- Reason: check red after merging newer develop (try 3 of 3, claude-opus-5-5; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry)
- For: for overwatch: fix the blocker and retry
- Assessment (needs a fact or a design decision only Josh has?): no · vault/plans/EZD-3038a.md, Attempt 3
- Branch: t/EZD-3038a · worktree: .claude/worktrees/EZD-3038a
- Last output:
```
e:78606) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
EZD-423 editor route compressed JavaScript: 474623 bytes
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
EZD-2080 editor route compressed download: 474623 bytes
(node:78608) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
EZD-2157 Projects page: 223534 JavaScript and CSS + 67339 HTML bytes
EZD-2212 largest parts before any input (minified bytes): [["pkg:three",560190],["pkg:react-dom",207485],["pkg:next",206963],["pkg:zod",74927],["app:editor/plan",61665],["geometry:schema",41078],["app:editor/features",31377],["pkg:react-server-dom-turbopack",24174],["app:editor/tools",23557],["app:editor/layers",17027],["geometry:drawing",15810],["app:components/shell",15674],["app:lib/outbox",15521],["app:editor/selection",14832],["geometry:fixtures",13449],["other:turbopack:",11189],["app:editor/status",10780],["geometry:rooms",9530],["geometry:snap",8849],["pkg:react",8305]]
EZD-2212 editor route compressed download: 474623 bytes
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  ✘   530 [desktop] › e2e/left-panel.spec.ts:152:7 › EZD-218 left panel: Layers and Rooms › EZD-218 B1 tabs, eyes and the Rooms list; a click inside a room selects it; Delete leaves it (10.2s)
  ✘   571 [desktop] › e2e/net-guard.spec.ts:14:7 › EZD-021 net guard in browser tests › EZD-021 T14 (a) a page request to a live host fails the test (120ms)
  ✘   572
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-2182 | 2026-12-19T00:10:57Z | 2026-12-19T00:26:15Z | josh | could not create worktree (try 3 of 3, claude-opus-5-5; earlier: could not create worktree; for overwatch: fix the blocker and retry) |
| EZD-2178 | 2026-12-17T21:00:38Z | 2026-12-17T21:01:20Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2177 | 2026-12-17T20:59:12Z | 2026-12-17T21:01:20Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2176 | 2026-12-17T20:58:04Z | 2026-12-17T21:01:20Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2175 | 2026-12-17T20:56:26Z | 2026-12-17T21:01:20Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2174 | 2026-12-17T20:54:52Z | 2026-12-17T21:01:20Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2195 | 2026-12-17T20:53:21Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2194 | 2026-12-17T20:51:23Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2193 | 2026-12-17T20:50:23Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2192 | 2026-12-17T20:49:24Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2191 | 2026-12-17T20:48:37Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2190 | 2026-12-17T20:47:38Z | 2026-12-17T21:01:19Z | josh | builder made no commits (try 3 of 3, claude-fable-5-2; earlier: builder made no commits; for overwatch: fix the blocker and retry) |
| EZD-2158 | 2026-12-14T18:56:51Z | 2026-12-14T19:01:13Z | josh | check red after merging newer develop (try 4 (retried), claude-fable-5-2; earlier: check red after merging newer develop; for overwatch: fix the blocker and retry) |
| EZD-2158 | 2026-12-14T14:05:20Z | 2026-12-14T14:31:43Z | josh | check red after merging newer develop (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2149 | 2026-12-12T17:57:20Z | 2026-12-12T18:17:54Z | josh | check red after merging newer develop (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2138 | 2026-12-12T16:08:59Z | 2026-12-12T16:17:59Z | josh | check red after merging newer develop (try 4 (retried), claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-2138 | 2026-12-12T09:45:19Z | 2026-12-12T09:48:58Z | josh | check still red after 2 fix rounds (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-611b | 2026-12-02T06:37:05Z | 2026-12-02T06:55:05Z | overwatch | develop kept moving: 3 merge rounds (try 3 of 3, claude-fable-5-2; earlier: develop kept moving: 3 merge rounds; for overwatch: fix the blocker and retry) |
| EZD-738 | 2026-12-01T20:11:27Z | 2026-12-01T20:29:25Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2051 | 2026-12-01T19:53:03Z | 2026-12-01T19:59:14Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after a review fix) |
