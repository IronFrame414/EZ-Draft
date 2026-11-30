# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-1713 · Onboarding a new company
- When: 2026-11-30T07:42:34Z
- Reason: check red after merging newer develop (first try: check still red after 2 fix rounds)
- Branch: t/EZD-1713 · worktree: .claude/worktrees/EZD-1713
- Last output:
```
ZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  ✘  665 [desktop] › e2e/status-bar.spec.ts:264:7 › EZD-219 status bar popovers › EZD-219 B4 the live cursor readout makes no React commit (3.0s)
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  754 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  755 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
  -  795 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  796 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  797 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  832 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [desktop] › e2e/status-bar.spec.ts:264:7 › EZD-219 status bar popovers › EZD-219 B4 the live cursor readout makes no React commit 
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: 185
    Received: 187
      297 |     const before = await stable();
      298 |     for (let i = 1; i <= 4; i++) await moveTo(page, 98 + i, 55.5);
    > 299 |     expect(await stable()).toBe(before);
          |                  
```

## EZD-516 · Beam finish, More menu, canvas
- When: 2026-11-30T13:09:38Z
- Reason: check still red after 2 fix rounds (first try: check red after merging newer develop)
- Branch: t/EZD-516 · worktree: .claude/worktrees/EZD-516
- Last output:
```
cripts/release/__tests__/scratch-check-local.test.mjs scripts/release/__tests__/scratch-check.test.mjs scripts/release/__tests__/scratch-start-notes.test.mjs scripts/release/__tests__/sql-scan.test.mjs scripts/release/__tests__/stack-ports.test.mjs scripts/release/__tests__/tags.test.mjs scripts/release/__tests__/vercel-api.test.mjs scripts/release/__tests__/workflow.test.mjs scripts/test-harness/db-lock.test.mjs
full log: /Users/josh/Projects/ezdraft/.claude/worktrees/EZD-516/check.log

== failure lines ==
not ok 9 - scripts/backup/__tests__/restore-drill.test.mjs
  location: '/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-516/scripts/backup/__tests__/restore-drill.test.mjs:1:1'
  error: 'test timed out after 300000ms'
  code: 'ERR_TEST_FAILURE'
not ok 52 - scripts/db/__tests__/types-check.test.mjs
  location: '/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-516/scripts/db/__tests__/types-check.test.mjs:1:1'
  error: 'test timed out after 300000ms'
  code: 'ERR_TEST_FAILURE'

== last lines ==
      type: 'test'
      ...
    # Subtest: EZD-023a T10 findUnverifiable: cascade and dynamic text (Step 3)
    ok 5 - EZD-023a T10 findUnverifiable: cascade and dynamic text (Step 3)
      ---
      duration_ms: 0.468916
      type: 'test'
      ...
    1..5
ok 603 - EZD-023a sql scan
  ---
  duration_ms: 5.042
  type: 'suite'
  ...
# Subtest: EZD-325 scratch stack ports
    # Subtest: EZD-325 T1 scratch stack ports are bare integers below 32768 and not shared
    ok 1 - EZD-325 T1 scratch stack ports are bare integers below 32768 and not shared
      ---
      duration_ms: 7.767417
      type: 'test'
      ...
    1..1
ok 604 - EZD-325 scratch stack ports
  ---
  duration_ms: 8.820583
  type: 'suite'
  ...
# Subtest: EZD-023a release tags
    # Subtest: EZD-023a T13 Tag order: listReleaseTags sorts by phase then patch and ignores other names
    ok 1 - EZD-023a T13 Tag order: listReleaseTags sorts by phase then patch and ignores other names
      ---
      duration_ms: 3.994417
      type: 'test'
      ...
    # Subtest: EZD-360 T6 compareReleaseTags orders phase-56 after phase-5.3 and before phase-6 (AC-EZD-360-3)
    ok 2 - EZD-360 T6 compareReleaseTags orders phase-56 after phase-5.3 and before phase-6 (AC-EZD-360-3)
      ---
      duration_ms: 1.569542
      type: 'test'
      ...
    # Subtest: EZD-360 T7 a Phase 6 pull request after phase-56 gets phase-6 (AC-EZD-360-3)
    ok 3 - EZD-360 T7 a Phase 6 pull request after phase-56 gets phase-6 (AC-EZD-3
```

## EZD-641 · Scope of work match check
- When: 2026-11-30T13:28:39Z
- Reason: check red after merging newer develop (first try: check still red after 2 fix rounds)
- Branch: t/EZD-641 · worktree: .claude/worktrees/EZD-641
- Last output:
```
cripts/release/__tests__/scratch-check-local.test.mjs scripts/release/__tests__/scratch-check.test.mjs scripts/release/__tests__/scratch-start-notes.test.mjs scripts/release/__tests__/sql-scan.test.mjs scripts/release/__tests__/stack-ports.test.mjs scripts/release/__tests__/tags.test.mjs scripts/release/__tests__/vercel-api.test.mjs scripts/release/__tests__/workflow.test.mjs scripts/test-harness/db-lock.test.mjs
full log: /Users/josh/Projects/ezdraft/.claude/worktrees/EZD-641/check.log

== failure lines ==
not ok 52 - scripts/db/__tests__/types-check.test.mjs
  location: '/Users/josh/Projects/ezdraft/.claude/worktrees/EZD-641/scripts/db/__tests__/types-check.test.mjs:1:1'
  error: 'test timed out after 300000ms'
  code: 'ERR_TEST_FAILURE'

== last lines ==
      type: 'test'
      ...
    # Subtest: EZD-023a T10 findUnverifiable: cascade and dynamic text (Step 3)
    ok 5 - EZD-023a T10 findUnverifiable: cascade and dynamic text (Step 3)
      ---
      duration_ms: 0.436583
      type: 'test'
      ...
    1..5
ok 603 - EZD-023a sql scan
  ---
  duration_ms: 10.455
  type: 'suite'
  ...
# Subtest: EZD-325 scratch stack ports
    # Subtest: EZD-325 T1 scratch stack ports are bare integers below 32768 and not shared
    ok 1 - EZD-325 T1 scratch stack ports are bare integers below 32768 and not shared
      ---
      duration_ms: 10.74275
      type: 'test'
      ...
    1..1
ok 604 - EZD-325 scratch stack ports
  ---
  duration_ms: 11.961291
  type: 'suite'
  ...
# Subtest: EZD-023a release tags
    # Subtest: EZD-023a T13 Tag order: listReleaseTags sorts by phase then patch and ignores other names
    ok 1 - EZD-023a T13 Tag order: listReleaseTags sorts by phase then patch and ignores other names
      ---
      duration_ms: 2.263791
      type: 'test'
      ...
    # Subtest: EZD-360 T6 compareReleaseTags orders phase-56 after phase-5.3 and before phase-6 (AC-EZD-360-3)
    ok 2 - EZD-360 T6 compareReleaseTags orders phase-56 after phase-5.3 and before phase-6 (AC-EZD-360-3)
      ---
      duration_ms: 0.197709
      type: 'test'
      ...
    # Subtest: EZD-360 T7 a Phase 6 pull request after phase-56 gets phase-6 (AC-EZD-360-3)
    ok 3 - EZD-360 T7 a Phase 6 pull request after phase-56 gets phase-6 (AC-EZD-360-3)
      ---
      duration_ms: 1.249709
      type: 'test'
      ...
    # Subtest: EZD-360 T8 a Phase 56 pull request after phase-5 gets phase-56 (AC-EZD-360-3)
    ok 4 - EZD-360 T8 a Phase 56 pull request after phase-5 gets phase-56 (AC-EZ
```

## EZD-2049 · Loop: the builder names every acceptance criterion in a test before the first check, not after review
- When: 2026-11-30T14:45:57Z
- Reason: check still red after 2 fix rounds (first try: check still red after 2 fix rounds)
- Branch: t/EZD-2049 · worktree: .claude/worktrees/EZD-2049
- Last output:
```
tant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T18 provider errors map to D-Map with one request, no usage row and no model change
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T19 a reply that does not parse is billed when usage came back, and free when it did not
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T19 a reply that does not parse is billed when usage came back, and free when it did not
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T20 one prompt in flight, 30 a minute, and the time budget and a closed tab end the call
SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
stderr | src/app/api/projects/[id]/assistant/route.test.ts > EZD-5602 assistant route > T22 a failed usage write is reported and the answer stands
SentryPropagator: Injecting trace data of a different context than 
```

## EZD-721 · Export menu
- When: 2026-11-30T15:02:39Z
- Reason: check still red after 2 fix rounds (first try: check still red after 2 fix rounds)
- Branch: t/EZD-721 · worktree: .claude/worktrees/EZD-721
- Last output:
```
-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  753 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  754 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
  -  795 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  796 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  797 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  830 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [desktop] › e2e/plan-thumbnail-capture.spec.ts:138:7 › EZD-224b plan thumbnail capture › EZD-224b T-B1 a benchmark checkpoint saves one 440 x 256 WebP with one extra frame 
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: 3
    Received: 4
      174 |     expect(out.bytes).toBeLessThanOrEqual(40959);
      175 |     expect([80, 70, 60, 50, 40]).toContain(out.quality);
    > 176 |     expect(await stat(page, 'frames')).toBe(framesBefore + 1);
          |                                        ^
     
```

## EZD-801 · Detail data and editor shell
- When: 2026-11-30T19:20:01Z
- Reason: check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.)
- Branch: t/EZD-801 · worktree: .claude/worktrees/EZD-801
- Last output:
```
n, Settings and field pack @desktop @ipad
  -  664 [desktop] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  752 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  753 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
  -  794 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  795 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  796 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  832 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [desktop] › e2e/plan-thumbnail-capture.spec.ts:138:7 › EZD-224b plan thumbnail capture › EZD-224b T-B1 a benchmark checkpoint saves one 440 x 256 WebP with one extra frame 
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: 3
    Received: 14
      174 |     expect(out.bytes).toBeLessThanOrEqual(40959);
      175 |     expect([80, 70, 60, 50, 40]).toContain(out.quality);
    > 176 |     expect(await stat(page, 'frames')).toBe(framesBefore + 1);
          |                                        ^
      177 |   
```

## EZD-738 · Plumbing, mechanical and tile sheets
- When: 2026-11-30T19:54:11Z
- Reason: check red after merging newer develop (first try: check red after merging newer develop)
- Branch: t/EZD-738 · worktree: .claude/worktrees/EZD-738
- Last output:
```
ith per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  664 [desktop] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
[WebServer] SentryPropagator: Injecting trace data of a different context than the active one is not supported. Skipping injection.
  -  752 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure narrow-1023x768 looks as before @ipad
  -  753 [ipad-landscape] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure portrait-820x1180 looks as before @ipad
[WebServer] Error: aborted
[WebServer]     at ignore-listed frames {
[WebServer]   code: 'ECONNRESET'
[WebServer] }
  -  793 [ipad-landscape] › e2e/style-split-screens.spec.ts:101:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 sign-in @desktop @ipad
  -  794 [ipad-landscape] › e2e/style-split-screens.spec.ts:107:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 Projects, editor Plan, Settings and field pack @desktop @ipad
  -  795 [ipad-landscape] › e2e/style-split-screens.spec.ts:149:7 › EZD-1996 screens look the same with per-page CSS › AC-EZD-1996-2 the same screens reached by moving around the app without a reload @desktop @ipad
  -  832 [phone] › e2e/ezd-2026-field-measure-wide.spec.ts:214:9 › EZD-2026 Field measure screenshots before / after (AC-EZD-2026-2) › EZD-2026 field measure phone-390x844 looks as before @phone
  1) [desktop] › e2e/plan-thumbnail-capture.spec.ts:138:7 › EZD-224b plan thumbnail capture › EZD-224b T-B1 a benchmark checkpoint saves one 440 x 256 WebP with one extra frame 
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: 3
    R
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-2021 | 2026-11-28T01:16:32Z | 2026-11-28T01:29:16Z | overwatch | check red after a review fix (first try: check red after merging newer develop) |
| EZD-2019 | 2026-11-27T23:09:37Z | 2026-11-27T23:29:45Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
| EZD-2019 | 2026-11-27T19:09:41Z | 2026-11-27T19:29:19Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after a review fix) |
| EZD-2030 | 2026-11-27T12:57:50Z | 2026-11-27T12:59:35Z | overwatch | check red after merging newer develop (first try: check red after a review fix) |
| EZD-2029 | 2026-11-27T11:03:52Z | 2026-11-27T11:14:41Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2000 | 2026-11-27T04:12:31Z | 2026-11-27T04:29:39Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
