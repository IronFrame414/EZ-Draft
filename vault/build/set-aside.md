# Set-aside tickets

Tickets that failed twice (a first failure is retried automatically). These need Josh. Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-611b · Code rules: Florida Residential Ch. 3 (1 of 4)
- When: 2026-12-01T18:11:09Z
- Reason: review still failing after 2 fix rounds (first try: check red after a review fix)
- Branch: t/EZD-611b · worktree: .claude/worktrees/EZD-611b
- Last output:
```
[
 {
  "file": "app/src/lib/code-check/fbc-residential-ch3-rules.ts",
  "line": 545,
  "problem": "R3-011 (lotLine) reports a missing Fire separation distance on the opening, and R3-035 (recessedInsulation, line 626) reports a missing Ceiling is insulated on the recessed light. Those fields exist only on the wall and the room (needs-fields.ts places WALL and ROOM), so the Check list says \"Fire separation distance not set in {window}\" / \"Ceiling is insulated not set in {light}\" and Go to selects an object whose Code section does not show the field; the user cannot clear the row. Same defect already fixed here for R3-037 to R3-040.",
  "fix": "Report the missing value on the object that holds the field, as roomVerdictRule does: R3-011 cannot-check on the host wall (once per wall with a new outer opening), fail stays on the opening; R3-035 cannot-check for Ceiling is insulated on the room holding the light (once per room), IC-rated and Airtight stay on the light. Add tests asserting objectId."
 },
 {
  "file": "app/src/lib/code-check/fbc-residential-ch3-rules.ts",
  "line": 468,
  "problem": "R3-012 and R3-013 need dwelling_type (RULE_NEEDS in needs-fields.ts), but when the project's Dwelling type is not set separationWallWhen is false and the rules give no result for an unflagged wall: a missing needed value passes silently instead of cannot-check naming it (AC-EZD-611b-2; 09c \"says so instead of passing\"). No test covers Dwelling type not set.",
  "fix": "When dwelling_type is not set, have R3-012 and R3-013 return cannot-check naming the Dwelling type field label (once, on the anchor room like R3-007, or on the outer walls in the work); add a test for each."
 },
 {
  "file": "app/src/lib/code-check/fbc-residential-ch3-rules.ts",
  "line": 404,
  "problem": "R3-022's garage ceiling check runs only when attic_present === true; with Attic present not set the ceiling half of the rule gives no result, so missing data reads as a pass (09c; Settled row 2: an Automatic rule whose value is not held behaves like Needs data, cannot-check naming the value).",
  "fix": "For a garage room, when attic_present is not set return cannot-check naming the Attic present field label; keep true -> check Ceiling board and false -> no result. Add a test."
 }
]
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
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
| EZD-727 | 2026-11-29T13:55:13Z | 2026-11-29T22:02:56Z | josh | regenerating app/src/server/db/database.types.ts after the merge failed (db:up) (first try: check red after merging newer develop) |
