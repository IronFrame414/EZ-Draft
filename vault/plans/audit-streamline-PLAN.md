# Streamlining audit: plan (not started)

Asked for by Josh, 2026-12-31 (chat): "480 for now. then when finished and tested we will work to streamline the system. as with all things ive built in the past, fixes were built on top instead fixed at the root, which causes a lot of bloat. systems within the platform get built more than once, opposed to using something as a tool to repeat the action or process that is needed. these need to be planned for a future audit"

## When
Changed by Josh, 2027-01-02 (chat): "run the audit when the currect fix tickets are complete". It starts when the fix tickets EZD-2228 to EZD-2248 have all merged. It no longer waits for Josh to test the live site. The audit is read-only, and no ticket is filed from it until Josh picks from the short list (How, step 2).

## What it answers
1. **Built more than once:** which actions or processes exist in several places and should be one shared tool that every screen uses.
2. **Fixed on top:** which fixes work around a cause that is still there. Read the "Fix:" tickets and the files changed by the most fixes, find the cause, and say what fixing it there would let us delete.
3. **Not used:** code, screens, settings, tables, translations and packages nothing reaches any more.
4. **Editor download:** what is in it, how low it can reasonably go, and the cleanup to get there. Josh's goal to test: 420,000 bytes. On 2026-12-31 it measured 468,975 with the hard limit at 480,000. Afterwards the limit is lowered to just above the result, so it stays small.
5. **Keeping it that way:** a gate check that fails when a new copy of a shared tool is added.

## Starting evidence (quick scan of develop, 2026-12-31)
About 2,500 source files and 379,000 lines in app/src, packages/geometry/src and worker, tests left out. Matching was by name and text only, so each row needs a reader before anything is merged.

| What | Where | Found |
| --- | --- | --- |
| `fail` (API error reply) | 208 files | 18 versions; 156 files hold the identical one |
| `lower` | 98 files | 3 versions; 55 identical |
| `isRecord` | 23 files | 4 versions; 19 identical |
| `segmentDistance` (distance from a point to a line) | 13 files | 10 versions of what looks like one formula |
| `num` | 30 files | 15 versions |
| `levelOf` | 23 files | 12 versions |
| Copied blocks of 10 or more lines | 253 files | largest: finish-suggestions and supplier-tags/read-codes routes; NEC 100-230-1 and -2 rules; OnboardingSteps and CompanyForm; DeviceMenu and EditMenu; StoneSlabForm and TilePlankForm |

Look at these larger systems too, since a scan for copied text cannot find them: forms and settings pages, inspector panels, save and undo paths, file uploads, sheet drawing against on-screen drawing, takeoff quantities, and lazy loading of editor parts (EZD-423, 2080, 2212 and 2227 each made room under the same limit).

## How
1. Read-only audit, one reader per question above, at most three at a time. Report: `vault/plans/audit-streamline-<date>.md`, each finding with files, the cause, what gets deleted, risk and size.
2. Josh gets a short list in plain words, ordered by benefit against risk, and picks.
3. Each pick is one ticket: build or choose the one shared tool, move every use to it, delete the copies in the same ticket. A ticket that adds a tool and leaves the copies is not done.
4. What the user sees does not change. Existing tests are not loosened; where the copies behave differently, the difference is listed for a decision, not silently merged. Numbers (code rules, geometry, takeoff) are checked against the spec or code book.
5. Before and after are recorded: lines of code, files, download size, gate time.
