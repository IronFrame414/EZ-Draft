# Assumptions: EZD-922b

Choices the spec, decisions and mockups did not settle, and user-visible text not on a mockup (CLAUDE.md rules 1 and 6). Add new rows at the end of the Open table. `node vault/tools/assumptions-index.mjs` rebuilds vault/build/assumptions.md and vault/build/wording-for-josh.md from these files.

## Settled

Recorded up to 2026-11-23, when Josh approved every "Wording for Josh" row (Q-0803), or confirmed by Josh on vault/build/wording-for-josh.md since.

| Ticket | Question or text | Choice made | Source |
| --- | --- | --- | --- |
| EZD-922b | View-only | No Add markup, or the lock held by someone else: Tag, Link, Read codes and Update plan are disabled, and Compare and selection still work. Flag needs only Flag to supplier, not the lock | S12 States, Permissions |
| EZD-922b | Offline | Read codes and Flag are disabled with "Needs connection" (spec text, used as written). Upload is disabled as elsewhere | S12 States |
| EZD-922b | Numbers for tests (rule 2) | Fixtures from EZD-916 and EZD-917. AC-2 holds the stubbed job and checks the bar reads the job's percent. AC-5: "HD30" not in the catalog or report, then "X1", both refused; "24 x 30 x 12" accepted | AC-EZD-922b-1..5 |

## Open

| Ticket | Question or text | Choice made | Source |
| --- | --- | --- | --- |
| EZD-922b | How the order report read starts and shows on S12 | Opening an order report row shows an Order report card in the canvas. With no confirmed lines and no read, Read order report starts EZD-916's import of that one file (POST /api/projects/[id]/imports, so it needs Edit model and See company costs, as there). The S12 Upload button does not start the read by itself. While the import job runs, the card shows "Reading the order report…" and a bar at the job's percent, followed on the project channel; it is found again after a reload from the newest import job naming the file (GET /api/projects/[id]/supplier-tags/report-read, View projects and See company costs, never the job payload) | S12 States Loading, Decisions 2; assumptions EZD-916 "Not built here", "How lines are read" |
| EZD-922b | After the read is done | Lines land only on Finish in Import review (EZD-916), so a finished read with no confirmed lines shows "Review lines", a link to /projects/[id]/import/[jobId]; the screen does not jump there by itself. A report with confirmed lines shows "{n} lines read". A failed read says so and offers Read order report again | S12 Decisions 2; assumptions EZD-916 |
| EZD-922b | Update plan for a member without Add markup | Off, with Tag, Link and Read codes (Settled "View-only"), even with Edit model. The tool hint then reads the view-only line; with the lock held elsewhere it keeps EZD-917's locked line | Settled "View-only" |
| EZD-922b | Read order report offline | Off with "Needs connection", as Read codes. The Upload button is off offline with "Needs connection" as its tooltip; Upload files in the staged list is off too | Settled "Offline" |
| EZD-922b | Empty canvas | With no supplier files the canvas says "Upload the supplier files to start." beside the panel's EZD-914 prompt, instead of "Pick a supplier file to open it." | S12 States Empty |
| EZD-922b | Wording for Josh to confirm | "Upload the supplier files to start."; "View only. Tagging needs the Add markup permission."; "Needs connection" (Upload tooltip, Read order report); card title "Order report"; "Not read yet. Read it to use its lines for tags and Compare."; "Read order report"; "{n}%" beside the bar; "Couldn't read the order report. Try again."; "Read. Confirm the lines in Import review."; "Review lines"; "{n} lines read". "Reading the order report…" is EZD-916's approved wording | CLAUDE.md rule 6 |
| EZD-922b | Read again after a finished read (adds to the row "After the read is done") | A finished read with no confirmed lines shows Read order report beside "Review lines", since Cancel import leaves the job done with no lines and the report would otherwise never be read again from this screen | S02 Controls Cancel import (EZD-313); S12 States Loading |
