# Set-aside tickets

Tickets set aside after a failed try. A failed try is assessed and retried on Fable; a ticket is set aside only when its assessment says it needs a fact nobody in the repo can supply or a design decision only Josh can make (needs Josh), or after its third failed try (for overwatch: fix the blocker and retry). Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2227 · Fix: the editor first load is back at its 480,000-byte limit, so each ticket that adds a little editor code loses a try
- When: 2026-12-31T11:32:58Z
- Reason: check red after merging newer develop (try 3 of 3, claude-opus-5-5; earlier: review still failing after 2 fix rounds; for overwatch: fix the blocker and retry)
- For: for overwatch: fix the blocker and retry
- Assessment (needs a fact or a design decision only Josh has?): no · vault/plans/EZD-2227.md, Attempt 3
- Branch: t/EZD-2227 · worktree: .claude/worktrees/EZD-2227
- Last output:
```
g injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
(node:64460) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
EZD-423 editor route compressed JavaScript: 470519 bytes
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
EZD-2080 editor route compressed download: 470519 bytes
(node:64458) [THREE_CJS_DEPRECATED] DeprecationWarning: `require("three")` is deprecated and will be removed.
Replace `const THREE = require("three")` with `import * as THREE from "three"`.
(Use `node --trace-deprecation ...` to show where the warning was created)
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
EZD-2157 Projects page: 223664 JavaScript and CSS + 67551 HTML bytes
EZD-2212 largest parts before any input (minified bytes): [["pkg:three",560190],["pkg:react-dom",207485],["pkg:next",206963],["pkg:zod",74927],["app:editor/plan",62575],["geometry:schema",42274],["app:editor/features",33047],["pkg:react-server-dom-turbopack",24174],["geometry:drawing",18353],["app:editor/tools",17327],["app:components/shell",15913],["app:lib/outbox",15558],["app:editor/selection",15444],["app:editor/layers",14876],["geometry:fixtures",13434],["app:editor/status",12443],["other:turbopack:",11189],["geometry:rooms",9530],["pkg:react",8305],["app:editor/shared",8296]]
EZD-2212 editor route compressed download: 470519 bytes
EZD-2227 largest parts before any input (minified bytes): [["pkg:three",560190],["pkg:react-dom",207485],["pkg:next",206963],["pkg:zod",74927],["app:editor/plan",62575],["geometry:schema",42274],["app:editor/features",33047],["pkg:react-server-dom-turbopack",24174],["geometry:drawing",18353],["app:editor/tools",17327],["app:components/shell",15913],["app:lib/outbox",15558],["app:editor/selection",15444],["app:editor/layers",14876],["geometry:fixtures",13434],["app:editor/status",12443],["other:turbopack:",11189],["geometry:rooms",9530],["pkg:react",8305],["app:editor/shared",8296]]
EZD-2227 edit
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-3038a | 2026-12-24T07:40:36Z | 2026-12-24T07:41:09Z | josh | check red after merging newer develop (try 3 of 3, claude-opus-5-5; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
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
