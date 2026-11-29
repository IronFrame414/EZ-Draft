# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-640 · Common loads list
- When: 2026-11-28T23:07:05Z
- Reason: check red after merging newer develop (first try: check red after merging newer develop)
- Branch: t/EZD-640 · worktree: .claude/worktrees/EZD-640
- Last output:
```
t' and 'LazyExoticComponent<T>'.
src/components/settings/sheet-presets/SheetPresetsPage.tsx(859,9): error TS2859: Excessive complexity comparing types '({ testId, label, hint, on, readOnly, onChange, }: { testId: string; label: "dev.messages.sample" | "dev.messages.greeting" | "dev.messages.items" | "dev.states.loaded" | "dev.states.sample_error" | "dev.states.sample_toast" | ... 3247 more ... | "client.sheets_failed"; hint: "dev.messages.sample" | ... 3252 more .....' and 'LazyExoticComponent<T>'.
src/components/settings/sheet-presets/SheetPresetsPage.tsx(859,9): error TS2859: Excessive complexity comparing types '{ testId: string; label: "dev.messages.sample" | "dev.messages.greeting" | "dev.messages.items" | "dev.states.loaded" | "dev.states.sample_error" | "dev.states.sample_toast" | ... 3247 more ... | "client.sheets_failed"; hint: "dev.messages.sample" | ... 3252 more ... | "client.sheets_failed"; on: boolean; readOnly: ...' and 'RefAttributes<InstanceType<T>>'.
src/components/states/InlineError.retry.test.tsx(13,12): error TS2859: Excessive complexity comparing types '(props: DetailedHTMLProps<ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>) => Element' and 'LazyExoticComponent<T>'.
src/components/states/InlineError.retry.test.tsx(17,1): error TS2859: Excessive complexity comparing types '() => void' and 'SuiteFactory<OverrideExtraContext>'.
src/components/states/InlineError.retry.test.tsx(18,3): error TS2859: Excessive complexity comparing types '() => void' and 'TestFunction<ExtraContext>'.
src/editor/plan/PlanCanvas.tsx(37,10): error TS2859: Excessive complexity comparing types '(result: "failed" | "ready" | "detached") => void' and '(value: "failed" | "ready" | "detached") => TResult1 | PromiseLike<TResult1>'.
src/editor/plan/PlanCanvas.tsx(37,10): error TS2859: Excessive complexity comparing types '{}' and '(value: "failed" | "ready" | "detached") => TResult1 | PromiseLike<TResult1>'.
src/editor/status/PlanStatus.tsx(199,7): error TS2859: Excessive complexity comparing types '({ testId, label, value, dialogLabel, focusSelector, children, }: { testId: string; label: "dev.messages.sample" | "dev.messages.greeting" | "dev.messages.items" | "dev.states.loaded" | "dev.states.sample_error" | "dev.states.sample_toast" | ... 3247 more ... | "client.sheets_failed"; value: string; dialogLabel: "de...' and 'LazyExoticComponent<T>'.
src/editor/status/PlanStatus.tsx(199,7): error TS2859: Excessive complexity comparing types '{ testId: string; la
```

## EZD-2046 · Fix: message-key types too complex for TypeScript (TS2859) once the catalog grows
- When: 2026-11-29T01:57:06Z
- Reason: builder made no commits (first try: builder made no commits)
- Branch: t/EZD-2046 · worktree: .claude/worktrees/EZD-2046
- Last output:
```
You're out of usage credits. Switch to another model, or manage usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message, to continue.
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
