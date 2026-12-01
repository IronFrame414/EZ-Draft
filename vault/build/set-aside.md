# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-801 · Detail data and editor shell
- When: 2026-12-01T18:50:35Z
- Reason: check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.)
- Branch: t/EZD-801 · worktree: .claude/worktrees/EZD-801
- Last output:
```
 pass
    - compressed total: 171763 bytes (budget 188542, js-size:terms)
    - files: 9
    Largest groups (bytes):
    - pkg:react-dom: 207485
    - pkg:next: 199447
    - pkg:@sentry/core: 57458
    - pkg:react-server-dom-turbopack: 24174
    - pkg:react: 8305
    - pkg:@sentry/browser: 7534
    - app:lib/errors: 5450
    - other:turbopack:///[turbopack]/shared/runtime/runtime-utils.ts: 4993
    - pkg:@sentry/conventions: 3603
    - pkg:scheduler: 3570
    - app:lib/pwa: 3262
    - pkg:@sentry/browser-utils: 2752
    - other:turbopack:///[turbopack]/browser/runtime/dom/runtime-backend-dom.ts: 2405
    - pkg:process: 2050
    - other:turbopack:///[turbopack]/browser/runtime/base/runtime-base.ts: 1954
    - (rest): 6682
    Watched packages:
    - @sentry/: 71347
    - @supabase/realtime-js: absent
    - @radix-ui/: absent
    - radix-ui: absent
    Findings:
    - none
    PERF FAIL: js-size:settings-libraries
    expect(received).toBe(expected) // Object.is equality
    Expected: 0
    Received: 1
      92 |     const r = runPerf(field.args);
      93 |     // (a)
    > 94 |     expect(r.status, r.stdout).toBe(0);
         |                                ^
      95 |     expect(r.stdout).toContain('PERF PASS');
      96 |
      97 |     // (b)
        at /Users/josh/Projects/ezdraft/.claude/worktrees/EZD-801/app/e2e/perf-check.spec.ts:94:32
    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/perf-check-EZD-017-perform-17f1f-sses-on-the-empty-shell-T1--perf/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────
    attachment #2: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results/perf-check-EZD-017-perform-17f1f-sses-on-the-empty-shell-T1--perf/test-failed-2.png
    ────────────────────────────────────────────────────────────────────────────────────────────────
    Error Context: test-results/perf-check-EZD-017-perform-17f1f-sses-on-the-empty-shell-T1--perf/error-context.md
    Error Context: test-results/perf-check-EZD-017-perform-17f1f-sses-on-the-empty-shell-T1--perf/error-context.md
    attachment #5: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/perf-check-EZD-017-perform-17f1f-sses-on-the-empty-shell-T1--perf/trace.zip
    Usage:
        pnpm exec playwright show-trace test-results/perf-check-EZD-017-perform-17f1f-sses-o
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-516 | 2026-11-30T13:09:38Z | 2026-11-30T22:26:21Z | josh | check still red after 2 fix rounds (first try: check red after merging newer develop) |
| EZD-727 | 2026-11-29T23:36:01Z | 2026-11-30T11:24:33Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
