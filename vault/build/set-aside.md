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

## EZD-608 · Load calc inspector
- When: 2026-11-29T02:18:03Z
- Reason: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the inspector needs ~40 office.electrical.load_calc.* keys; +1 key typechecks, +10 fail. Work saved on local branches wip/EZD-608-ui (UI) and wip/EZD-608-core (key-free logic and tests). (first try: check still red after 2 fix rounds)
- Branch: t/EZD-608 · worktree: .claude/worktrees/EZD-608
- Last output:
```
branch is back at develop and clean.** The loop records a BLOCKED line only when a builder makes no commits. Otherwise it commits leftovers and sends them through check and review, which could merge half the ticket as done.
- **The UI is saved on local branch `wip/EZD-608-ui`.** It has the panel header and pill, line rows with their basis, total and ÷ 240V, the service bar, the code note, click-a-line rating overrides, the electrical inspector slot and the 40 keys. It is untested; vitest and lint were never run on it.
- **Work that typechecks with no new keys is on `wip/EZD-608-core`:**
  - the amber/red service bar logic behind both acceptance criteria;
  - storing a rating override in this project's load calc only;
  - the required lines for a panel with no load calc yet.
- **Tests:** 10 cases in `load-calc-view.test.ts` and 4 in `existing-panel.test.ts`, with numbers from the board house or worked by hand. Those two files plus `ac-ezd-614.test.tsx` pass (42 tests), and typecheck passes.
- **Lint:** fails on the conventions check (each test file needs a top-level describe titled with the ticket ID). I fixed the titles and reran it but didn't commit that fix, so `wip/EZD-608-core` still fails lint.
- **Assumptions (two rows on `wip/EZD-608-core` only):** the bar colour is judged on exact amps, not the rounded percent. One case for Josh to confirm: 149.5 A on a 200 A service shows "75%" but stays green with a 75% threshold. The second row covers how a panel with no stored load calc is worked out.
- **Next round:** after EZD-2046 lands, the UI round must settle one conflict. Showing only the load calc in the inspector would hide the device inspector (EZD-603). The UI branch shows the load calc only while nothing is selected.

BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the inspector needs ~40 office.electrical.load_calc.* keys; +1 key typechecks, +10 fail. Work saved on local branches wip/EZD-608-ui (UI) and wip/EZD-608-core (key-free logic and tests).
```

## EZD-1917 · RCP drawing: one file per ceiling item kind
- When: 2026-11-29T02:38:50Z
- Reason: check red after a review fix (first try: check red after a review fix)
- Branch: t/EZD-1917 · worktree: .claude/worktrees/EZD-1917
- Last output:
```
 pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
  29) [desktop] › e2e/shell-frame.spec.ts:79:7 › EZD-012c shell frame › EZD-012c done when: empty editor at 1600 × 1000 matches the frame sizes 
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('Local Supabase is not running: run pnpm db:up');
    Error: Local Supabase is not running: run pnpm db:up
    > 46 |   throw new Error('L
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
