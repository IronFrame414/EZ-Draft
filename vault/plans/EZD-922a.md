# EZD-922a · Reference states (screen 11)

## Attempt 1 (2026-12-06, claude-opus-5-5)
- Try: try 1 of 3, claude-opus-5-5. Written by the build loop.
- What failed: e2e/editor-contract.spec.ts:45 AC-EZD-1901-1 [desktop]: More tools flyout on a plain plan has 4 tools (catalog, detail-callout, reference, garage-door), test expects 3 and a FLOOR_RAIL list without 'reference'. All other tests passed.
- Cause: own code: The ticket made the Reference rail button show on every project (features/reference.tsx railProps dropped the !own.drawn guard, for S11 States Empty). The builder updated rail counts in 7 other e2e specs but never updated editor-contract.spec.ts. Deterministic, not flaky; this contract spec pins the rail list, which is why it also failed on EZD-1004, EZD-1006, EZD-2009, EZD-2052, EZD-2056. (loop.log: e2e/editor-contract.spec.ts also failed on EZD-1004, EZD-1006, EZD-2009, EZD-2052, EZD-2056)
- Next try: Keep the branch's work. In app/e2e/editor-contract.spec.ts add 'reference' to FLOOR_RAIL (comment EZD-922a) and change expect(more).toHaveLength(3) to 4; leave the top rail toHaveCount(17). Give the one-line reason in the commit message (rule 3). EZD-1005 also holds this file, so keep the edit minimal. Grep app/e2e and app/src for any other pinned rail/flyout counts, run that spec alone with playwright, then the gate. Do not hide the Reference button on plain plans to pass.
- Needs Josh: no
- Model for the next try: claude-fable-5-2.
