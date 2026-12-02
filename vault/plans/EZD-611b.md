# EZD-611b · Code rules: Florida Residential Ch. 3 (1 of 4)

Attempt notes (overwatch, Josh 2026-12-01 rule: every failed try is assessed). No earlier plan; build from the ticket's acceptance criteria and spec. The branch t/EZD-611b keeps the work so far.

## Attempts 1 to 3 (2026-12-01, claude-opus-5-5)
- Try 1 (05:59Z): check red twice, two review fails, then "check red after a review fix" (requeued). Try 2 (12:02Z, after a retry): check red once, a review fail, then cut off by the Mac restart. Try 3 (14:57Z): review failed 3 then 2 findings, set aside at 18:11Z, "review still failing after 2 fix rounds".
- Cause: this ticket's own code. The reviewer keeps finding cases where missing data passes silently or is reported on the wrong object. Each fix round closed some and the reviewer found the next of the same kind.
- Open findings at the set-aside (all in app/src/lib/code-check/fbc-residential-ch3-rules.ts):
  1. R3-011 (lotLine, ~545) and R3-035 (recessedInsulation, ~626) report the missing Fire separation distance / Ceiling is insulated on the opening or light, but those fields live on the wall and the room (needs-fields.ts). Report cannot-check on the host wall (once per wall) and on the room (once per room), as roomVerdictRule and the R3-037 to R3-040 fix already do; keep fail on the opening, IC-rated/Airtight on the light. Test objectId.
  2. R3-012 and R3-013 (~468): with Dwelling type not set they give no result. Return cannot-check naming the Dwelling type label (once, on the anchor room like R3-007). Test each.
  3. R3-022 (~404): garage ceiling check runs only when attic_present === true. When not set, cannot-check naming Attic present; true checks Ceiling board, false gives no result. Test it.
- Next try: before the first check, go through EVERY rule in the file against two questions, not only the three above: (a) for each value in RULE_NEEDS, what happens when it is not set? It must be cannot-check naming the field label (AC-EZD-611b-2, 09c, Settled row 2), never a silent pass. (b) Is the cannot-check row on the object whose Code section shows that field (needs-fields.ts)? Add one test per rule for "not set". This is what three review rounds kept finding one at a time.
- Model for the next try: claude-fable-5-2 (Josh's rule; the loop builds it on Opus until EZD-2056 merges).

## Attempt 2 (2026-12-02, claude-fable-5-2)
- Try: try 2 of 3, claude-fable-5-2. Written by the build loop.
- What failed: Try 2 passed check and review, then lost the merge race: develop moved 4 times (EZD-801, EZD-428, EZD-2051, EZD-516) while each ~30 min re-check ran, hitting merge_rounds=3 (loop.mjs:759). No test failed.
- Cause: other: Timing race at the merge step with 4 lanes merging; not the ticket's code and not a flaky test. Reviewed work is at commit 9e4b66bae, 3 commits (EZD-516 only) behind develop; no conflict expected (en.ts hunks far apart).
- Next try: Do not rebuild. In the fresh worktree run `git cat-file -t 9e4b66bae`; if present, `git merge --squash 9e4b66bae` (or `git diff develop...9e4b66bae | git apply --3way`) to restore the 13 reviewed files, run only the targeted vitest files (ch3 rules, registry, needs-fields, CheckResultsPanel), commit as feat(EZD-611b) with the changed-test reasons from 0f1684521, and finish fast so the merge window is short. Rebuild from the plan only if the commit is gone.
- Needs Josh: no
- Model for the next try: claude-fable-5-2.

## Attempt 3 (2026-12-02, claude-fable-5-2)
- Try: try 3 of 3, claude-fable-5-2. Written by the build loop.
- What failed: Try 3 passed check and review, then hit merge_rounds=3 at the merge step: develop moved 4 times (EZD-802, docs commit ef08c578b, EZD-2058, EZD-738) while each full re-check ran. No test failed at the end; the round-1 red on e2e/perf-check.spec.ts:89 did not recur.
- Cause: other: Timing race at the loop's merge step (scripts/loop.mjs:802) with 4 lanes and overwatch docs commits moving develop during each 20-30 min re-check; same as try 2. Not the ticket's code. Reviewed work is at branch tip 9ebd7d48d, 3 commits (EZD-738 only) behind develop; the only shared file is app/src/server/messages/catalogs/en.ts.
- Next try: Do not rebuild. Restore the reviewed work from 9ebd7d48d onto current develop (git merge --squash 9ebd7d48d; keep both sides' keys if en.ts conflicts), run only the targeted vitest files (fbc-residential-ch3-rules, registry, needs-fields, CheckResultsPanel, code-field-labels, ceiling-hvac), commit as feat(EZD-611b) with the changed-test reasons from 19316a230, and reach the merge step fast. If perf-check.spec.ts:89 goes red, re-run it alone before changing code. Overwatch: start the retry when other lanes are mid-build, and open a loop ticket so vault-docs-only develop moves do not use a …
- Needs Josh: no
- Model for the next try: claude-fable-5-2.
