# Set-aside tickets

Tickets set aside after a failed try. A failed try is assessed and retried on Fable; a ticket is set aside only when its assessment says it needs a fact nobody in the repo can supply or a design decision only Josh can make (needs Josh), or after its third failed try (for overwatch: fix the blocker and retry). Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2182 · Fix: the uploader is told in the app when an import is ready to review
- When: 2026-12-19T00:10:57Z
- Reason: could not create worktree (try 3 of 3, claude-opus-5-5; earlier: could not create worktree; for overwatch: fix the blocker and retry)
- For: for overwatch: fix the blocker and retry
- Assessment (needs a fact or a design decision only Josh has?): no · vault/plans/EZD-2182.md, Attempt 3
- Branch: t/EZD-2182 · worktree: .claude/worktrees/EZD-2182
- Last output:
```
Preparing worktree (new branch 't/EZD-2182')
fatal: '/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-2182' already exists
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-801 | 2026-12-01T18:50:35Z | 2026-12-01T18:59:35Z | overwatch | check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.) |
