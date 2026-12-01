# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2052 · Fix: the "no React commit" pointer tests stop catching one stray late commit when the Mac is busy
- When: 2026-12-01T12:34:43Z
- Reason: check still red after 2 fix rounds (first try: check red after merging newer develop)
- Branch: t/EZD-2052 · worktree: .claude/worktrees/EZD-2052
- Last output:
```
arness/e2e/seeded-users.ts:33:11)
    at restoreSeededUsers (/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-2052/app/test-harness/e2e/seeded-users.ts:55:5)
    at globalTeardown (/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-2052/app/test-harness/e2e/global-teardown.ts:13:5)
  1) [desktop] › e2e/editor-contract.spec.ts:48:7 › EZD-1901 editor feature contract › AC-EZD-1901-1 a plain plan keeps its rail tools, status items, left panel tabs and dev hooks 
    Error: expect(received).toEqual(expected) // deep equality
    - Expected  - 0
    + Received  + 1
    @@ -7,10 +7,11 @@
        ],
        "__ezdraftPlan": Array [
          "drawn",
          "drawnTexts",
          "handle",
    +     "lazyLoadsPending",
          "phase",
          "stats",
          "underlay",
        ],
        "__ezdraftSelection": Array [
    Call Log:
    - Timeout 5000ms exceeded while waiting on the predicate
      84 |         }, Object.keys(HOOKS)),
      85 |       )
    > 86 |       .toEqual(HOOKS);
         |        ^
      87 |
      88 |     // Section 2.6: the 3D hook arrives once the 3D view has opened.
      89 |     await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: '3D', exact: true }).click();
        at /Users/josh/Projects/ezdraft/.claude/worktrees/EZD-2052/app/e2e/editor-contract.spec.ts:86:8
    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/editor-contract-EZD-1901-e-6e957-ft-panel-tabs-and-dev-hooks-desktop/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────
    Error Context: test-results/editor-contract-EZD-1901-e-6e957-ft-panel-tabs-and-dev-hooks-desktop/error-context.md
    attachment #3: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/editor-contract-EZD-1901-e-6e957-ft-panel-tabs-and-dev-hooks-desktop/trace.zip
    Usage:
        pnpm exec playwright show-trace test-results/editor-contract-EZD-1901-e-6e957-ft-panel-tabs-and-dev-hooks-desktop/trace.zip
    ────────────────────────────────────────────────────────────────────────────────────────────────
  2) [desktop] › e2e/run-inspector.spec.ts:167:7 › EZD-419 Plan inspector: run selection › a view-only user reads the run inspector without opening a picker 
    PostgresError: could not extend file "base/5/19144": No space left on device
      36 |   const user = await createMember({
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-608 | 2026-11-29T02:18:03Z | 2026-11-29T10:44:14Z | josh | BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the inspector needs ~40 office.electrical.load_calc.* keys; +1 key typechecks, +10 fail. Work saved on local branches wip/EZD-608-ui (UI) and wip/EZD-608-core (key-free logic and tests). (first try: check still red after 2 fix rounds) |
| EZD-640 | 2026-11-28T23:07:05Z | 2026-11-29T10:44:14Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
