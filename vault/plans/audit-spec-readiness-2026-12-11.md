# Spec readiness audit of the finished system, 2026-12-11

Read-only audit, rerun of `audit-spec-readiness-2026-11-27.md` (Josh, 2026-11-27: "Run audits now and again after tickets are done"). Nothing was built, committed or pushed. The gate, e2e, database tests, Docker and servers were not run, so every finding below comes from reading files, not from running the app. Written by one agent.

The last run checked 240 unbuilt tickets for readiness. No buildable ticket is left, so this run checks the built code against the spec and Josh's decisions instead.

## Coverage: what was checked, and how deeply

| Check | Scope | Depth |
| --- | --- | --- |
| Ticket ledger: done, retired, held, running, set aside | all 931 tickets (`tickets.json`, `state.json`, `holds.json`) | every ticket, by script |
| AC rows exist for every ticket | all 931 | by script: 0 tickets without ACs, 0 AC ids missing from `acceptance-criteria.md` |
| Every AC of a done ticket is named in a test | 2,496 ACs (`scripts/conventions/ac-trace.mjs`, a read-only report) | by script; the 924 unnamed ones split by build date and phase, 10 read |
| Josh's decisions cited by a ticket, a prep file, code or docs | all 460 Q ids in `vault/spec/decisions/` | by script; the 20 uncited non-process ones read by hand. A citation shows a ticket knew the decision, not that the code obeys it |
| Spec section files with done tickets | all 88 section and screen files | by script (`spec_files`) |
| Events of section 07 emitted somewhere | all 47 event names | by script (grep of app and migrations, tests left out) |
| Tables of 03c, 03d, 03e exist | 61 names | by script; the 9 with no table of that name were not each traced to where they live |
| Permission keys gate something | all 37 keys in `catalog.ts` | by script |
| Workflows (06), imports and exports (08), company settings (10) | 60 features | keyword presence in code only: shows the feature exists, not that it is complete |
| Sections 06, 07, 08 (to line 44), 10, 12 | whole text | read by hand |
| Builder notes of things left out (`vault/build/assumptions/<ticket>.md`) | 557 files; 402 rows matched "not built", "no ticket", "follow-up" and similar | about 205 rows read (tickets from phase 11 on); about 25 followed into the code |
| Last run's findings X1 to X5 and J1 to J9 | all | each traced to a ticket, a decision and, where cheap, the code |
| Question files for Josh | all 26 `*-for-josh.md` and the three ledgers | by script (every "decision needed" id against the decisions files), then the newer un-numbered files read |
| Section 11 (non-functional), 04 (app shell), 03a/b/f/g, 09a to 09t, the code-rule catalog | - | **not done** in this run (the security, performance and a11y audits cover parts of 11) |
| Each screen file's Controls table against the code, row by row | S04b, S10, S13, S01, S07, S22: single rows only | **not done** as a full pass for any screen |
| Mockup boards against the screens | - | **not done** |

So: a control or rule that a builder never wrote down as left out, on a screen whose Controls table was not read here, can still be missing. The most reliable part of this run is the builder-notes pass, because builders recorded what they skipped; its weak side is that about half the matched rows (phases 0 to 10 and the weaker keyword hits) were not read.

## Counts

- 931 tickets: 889 done, 37 retired, 5 held. 0 unbuilt, 0 running, 0 set aside.
- AC trace: 924 of 2,496 ACs are not named in any test. All 924 belong to 361 tickets built before the trace rule (EZD-1955, 2026-11-26): phases 0 to 10 hold 883, phase 56 holds 31, phases 14 to 27 hold 10. No ticket built after the rule has an unnamed AC. An unnamed AC may still be tested under another name; that was not checked.
- Decisions: 82 of 460 ids are cited nowhere outside the decisions files; 62 are process-only. The other 20 are "no change", EZ Binder (v2), superseded, or the hold on EZD-141. None needs a ticket.
- Events: 43 of 47 are emitted. Not emitted: `change_order.sent`, `customer.synced`, `user.synced` (EZ Binder, Q-0190) and `translation.approved` (Q-0234). All four are decided, not gaps.
- Screens: every screen file has done tickets except S14 Change order hand-off (0: phase 13 left v1 with the EZ Binder connector, Q-0190 and Q-0222; the Scope PDF, EZD-735 and EZD-737, replaces it) and S16 Translation review (retired, Q-0234).
- Last run: X1 to X5 and J1 to J9 are all closed by a ticket or a decision (Q-0911 to Q-0919; EZD-2032 to EZD-2038, EZD-2023, EZD-2049). Still open from X5: the two low items in G15 below.

## Gaps that need a ticket

Severity is how much it hurts a real job. "Verified" means the code was read in this run.

### G1. The permit set PDF leaves out most of what the Sheets screen shows. High. Verified.

Spec: 08 Exports "Permit set"; 09h Sheet set rules ("A0.0 Cover + index + key"); S13 (title block, symbol key, keynotes, revision block); S15b; Q-0787 (work-area plan on A0.0).

What the PDF prints today (`app/src/server/jobs/pdf-export/write-pdf.ts` `PdfSheet` and `drawFrame`, `set-pages.ts`): the border, the empty title block column with the seal box and stamp area, the sheet title, scale and number, each viewport's drawing with scale bar and check dimension, the schedules and tables, placed details, renders on R1.0 and revision clouds.

What it does not print:
- The title block's values: company name, logo, license, contact, project, address, owner, parcel, date, drawn by, code edition, and the revisions table (NO, DATE, DESCRIPTION).
- Everything on the cover sheet A0.0: project block, scope of work, sheet index, general notes, required notes, the work-area plan.
- The symbol key (on every sheet or on the cover).
- Sheet annotations placed with the sheet rail: text, keynotes and the KEYNOTES box, callouts.

Four builders wrote this down and handed it to a later ticket that does not exist: `assumptions/EZD-715.md:23`, `EZD-704.md:24` ("Flagged for the overseer to queue"), `EZD-717.md:21`, `EZD-619.md:21`. The ACs of EZD-728, EZD-706, EZD-704 and EZD-619 are met on screen only. The client page's sheet images (EZD-2032) are built from the same pages, so they have the same holes.

Suggested ticket: **Permit set PDF prints the title block values, cover sheet, symbol key and sheet annotations**
1. An issued Rev 0 PDF of a fixture project shows on every sheet the title block values the Sheets preview shows (company, license, project, address, owner, date, code edition) and the revisions table with one row per issued revision.
2. A0.0 in the PDF holds the project block, scope of work, sheet index (one row per sheet in set order), general and required notes, and the work-area plan block when the project has a work area (Q-0787); the symbol key prints where the set's key placement says.
3. A keynote, a text note and a callout placed on a sheet print in the PDF at the place the preview draws them, with the KEYNOTES box; the client sheet images show the same.

### G2. Cabinets accepted in Import review are never written to the model. High. Verified.

Spec: 08 Imports "Supplier kitchen drawings" and "Supplier 2020 order report" ("most reliable cabinet input"); 06 W2 step 5 "accepted items become model objects"; section 12 Import.

`app/src/server/imports/finish-import.ts:126-130` drops accepted items of type `cabinet` (and `order_line`, which go to their own table) because `finish_import` takes walls, openings and rooms only (`assumptions/EZD-915.md:23`, "left to a follow-up ticket"). A supplier PDF import therefore yields walls and no cabinets.

Suggested ticket: **Finish import writes accepted supplier cabinets as cabinet runs and boxes**
1. After Finish on the supplier PDF fixture, each accepted cabinet is a box in a cabinet run on its wall, with the size and type its label gives (W3030 is a 30" x 30" wall cabinet), status Existing or New as reviewed.
2. A rejected cabinet writes nothing; nothing is written before Finish.
3. The run total against the wall length shows as for a drawn run, and the cabinet schedule lists the imported codes.

### G3. A countertop piece, seam or cutout cannot be deleted. Medium. Verified.

Spec: S04b Controls "Delete / Backspace | Global | Deletes selected piece, seam or cutout". `app/src/lazy/countertops/CountertopsView.tsx` handles Escape and undo only; no remove function exists for pieces, seams or cutouts (`assumptions/EZD-413.md:15`: "Undo removes one just placed").

Suggested ticket: **Countertops: Delete removes the selected piece, seam or cutout**
1. With a seam selected, Delete or Backspace removes it and the two pieces read as one again; one undo brings it back.
2. With a cutout selected, Delete removes it and the piece area goes back to its value without the cutout.
3. With a piece selected, Delete removes the piece, its edges and its row in the top schedule; without Edit model or the lock nothing is deleted.

### G4. A duct run cannot be selected, changed or deleted once placed. Medium. Verified.

Spec: Q-0780 ("keep duct layout in v1"); S03 selection and Delete apply to every drawn object. `assumptions/EZD-743.md:21`: "a run is not in the pick index, so it cannot be selected, deleted or resized after it is placed (Undo removes it)". No later code adds it (`app/src/editor/tools/controller/duct.ts` only places).

Suggested ticket: **Duct runs can be selected, moved, reshaped and deleted**
1. A click on a placed duct run selects it and the inspector shows its size and the equipment it serves.
2. Delete removes the selected run in one undo step; dragging a corner moves that corner and the run redraws on the plan and on M1.0.
3. A locked or hidden mechanical layer leaves the run unselectable, as for other objects.

### G5. Detail editor: text, leaders, dimensions and keynote bubbles cannot be selected, moved or deleted on the canvas; the canvas does not pan by drag. Medium. Verified in part.

Spec: S10 Controls "Canvas click: selects the smallest object", "Canvas drag: moves selection; attached leaders follow", "Keynote bubble click: selects the keynote and highlights its row". `assumptions/EZD-805.md:34` ("left for a later ticket") and `EZD-803.md:28` (pan). `detail-arrange.ts` edits shapes only; a keynote can be deleted from its row, nothing else. Pan was not re-checked in code.

Suggested ticket: **Detail editor: select, move and delete annotations; pan the canvas**
1. A click on a text, leader, dimension or keynote bubble selects it; a keynote bubble click highlights its Keynotes row.
2. A drag moves the selected annotation and Delete removes it, each one undo step; deleting a keynote renumbers the rest.
3. The detail canvas pans with the Pan tool, a middle-button drag and a two-finger drag.

### G6. Photos the crew add to a task cannot be opened by anyone. Medium. Verified.

Spec: S22 Layout (inspector: "photos") and Data shown (field_task photos); S17 Task row. The phone stores each photo (`task_photo` action) but the office inspector shows only a count (`app/src/editor/field-tasks/FieldTasks.tsx:668-672`; `assumptions/EZD-1409.md:24`: "viewing the photos is not built here").

Suggested ticket: **Field task photos can be viewed in the office and on the phone**
1. A task with 2 synced photos shows 2 thumbnails in the Field tasks inspector; a click opens the photo full size through a signed link.
2. The phone's task row opens the same photos; photos still queued on that phone show from the device.
3. A member of another company, or one outside the project's scope, gets no photo (database or storage test).

### G7. Spec sheet PDF and texture or photo files chosen on a catalog item are thrown away. Medium. Verified.

Spec: S09 Add product and item detail (Spec sheet PDF, Texture/photo rows); 03c `catalog_item.spec_sheet_path`, `texture_path`. `app/src/components/catalog-drawer/add-product-client.ts:123-133` strips both files before the save (`assumptions/EZD-1606.md:22`, `EZD-1607.md:24`). The user sees the file row and nothing says it was not kept. Related: a found image of a library item sits in the reading project's folder (`EZD-1606.md:23`).

Suggested ticket: **Catalog items keep their spec sheet PDF and texture or photo file**
1. Saving an item with a chosen PDF stores it and the item detail shows an Open link; a file over the size limit or of another type is refused with a message.
2. A chosen texture or photo is stored under the company's catalog folder, shows on the item card, and is used as the finish in 3D.
3. Another company cannot read either file (storage test); an item saved from a project read keeps its image after that project is deleted.

### G8. The Electrical status bar always says "NEC 2023 · FBC 9th ed.", even on an 8th Edition project. Low to medium. Verified.

Spec: Q-0765 (a project's edition comes from its permit application date); S06 status bar "code edition". `app/src/editor/electrical/ElectricalStatus.tsx:47` prints `DEFAULT_CODE_EDITION` (`assumptions/EZD-643.md:18`: "a follow-up ticket should wire it, since most Worth projects run the 8th Edition until..."). The check itself uses the right edition; only the label is wrong.

Suggested ticket: **Status bar and title block show the project's own code edition**
1. A project whose application date falls under the 8th Edition shows the 8th Edition text in the Electrical status bar.
2. The title block's code edition field (preview and PDF) shows the same edition as the code check ran with.
3. Changing the application date across the switch date changes both without a reload.

### G9. A PDF export is accepted by the server without the responsibility tick. Low. Verified.

Spec: Q-0209 "Before every PDF export and every permit issue the user ticks...". Issue refuses without it. `app/src/app/api/projects/[id]/exports/route.ts:27-31` still takes a Permit set or Scope PDF export body without `acknowledged` ("refused once the money route cases send it"; `assumptions/EZD-736.md:20`). The screens always send it, so this only matters for a direct call, but the history row is then missing.

Suggested ticket: **Exports route refuses a PDF export without the responsibility tick**
1. POST of a Permit set or Scope PDF export without `acknowledged: true` answers 400 and queues no job.
2. With it, the job is queued and `export.responsibility_acknowledged` is in the event log with the member and time.
3. The money-scan route cases send the flag; DXF and CSV exports are unchanged.

### G10 to G14. Small, each one ticket or one bundle

| # | Spec | Missing | Verified |
| --- | --- | --- | --- |
| G10 | S07 Controls "Saved view ... delete: Warn if a render or client gallery uses the view" | Delete gives no warning (`camera-views/[viewId]/route.ts:7`; `assumptions/EZD-1101.md:37`) | yes |
| G11 | S01 States "Offline: show cached projects that were opened on this device" | After an offline reload the Projects list cannot load (`assumptions/EZD-1709a.md:31`: "no ticket owns it") | notes only |
| G12 | S13 Controls "Rail: Title block", "Rail: Symbol key", "Rail: Viewport" | The sheet rail has Select, Pan, Cloud, Keynote, Text, Callout only; title block is edited in Settings, key placement and viewports in the left panel (`SheetRail.tsx:36-41`) | yes |
| G13 | Section 10 permission table; Q-0190 | "Create change orders" still shows in Users + permissions with "Draft and send to EZ Binder" and gates nothing (`catalog.ts:31`; no other use in app or migrations) | yes |
| G14 | CLAUDE.md rule 2; EZD-1955 | 924 ACs of 361 old tickets are named in no test | by script |

Suggested tickets:
- **Deleting a saved view warns when a render or a client link uses it.** ACs: deleting a view used by a render shows "Used by N renders" and needs a second press; an unused view deletes at once; the render keeps its camera after the delete.
- **Projects list shows this device's opened projects when offline.** ACs: after opening two projects online, an offline reload of Projects lists those two; New project stays disabled with the Offline banner; a project never opened on the device is not listed.
- **Sheet rail gets Title block, Symbol key and Viewport buttons.** ACs: Title block opens the title block fields for a member with that right; Symbol key sets On every sheet or On cover only; Viewport starts the viewport tool now in the left panel. Josh may prefer to leave these where they are (design question D3).
- **G13 waits on Josh (D1).**
- **AC trace backlog** (optional, tooling): ACs: the report lists, per old ticket, the test that covers each unnamed AC or "no test"; every "no test" on a product AC of phases 5 to 10 gets a test or a fix ticket; no existing test is weakened.

### G15. Recorded by builders as left out, not re-checked in code in this run

Each is one line in a builder's notes with no later ticket found by title. Worth one triage pass before any is ticketed.

- Supplier PDF pages are not drawn in the browser ("Supplier PDF pages are not shown here yet", `EZD-917.md:29`; the message was not found in the catalog, so this may be fixed).
- Electric utility point: no control to set its circuit or GFCI protection, so NE2-003 warns on every outdoor condenser (`EZD-630.md:53`).
- Uploading a new version of a reference needs Edit model as well as Upload references (`EZD-908.md:27`; the source-files route does check `edit_model`).
- Markup cannot be made offline though S11 States says edits are saved on the device (`EZD-907.md:19`, `EZD-1403.md:17`); `edit_lock.offline` is never set (`EZD-1403.md:18`). Both were in the last run's X5.
- "Edit in Detail" on the edge profile library (`EZD-1617.md:14`; last run's X5).
- A late backup has no "Older than its schedule" pill, because no rule says when a copy is late (`EZD-135b.md:15`).
- Tile box count uses one company default; a catalog item has no coverage per box (`EZD-1611a.md:15`).
- Winder and spiral stairs draw as a straight flight (`EZD-645.md:25`).
- A client Rev N still shows as "Version N" in the Versions panel, share links and project card (`EZD-719.md:22`).
- A switching zone whose room is deleted stays stored (`EZD-510.md:16`); several cabinet boxes cannot be edited at once (`EZD-406.md:12`).
- The crew's "New field pack issued" email is English only (`EZD-1421.md:28`).
- The issue checklist's load calc row reads "E2.0" on a two-floor set where the panel sheet is E3.0 (`EZD-708c.md:27`).
- The inspector's Status select is 26 px tall on touch screens (`EZD-2031.md:12`; belongs to the a11y audit).

## Held tickets

| Ticket | Verdict | Needs | From |
| --- | --- | --- | --- |
| EZD-003 Hosting and subdomain | Hold still valid, but narrower than it reads. The repo work merged 2026-10-19. Its one AC ("The app loads at the subdomain over HTTPS") has probably been true since 2026-10-24, when Josh let the live address serve the app (Q-0264); this run made no outside call to confirm it. What is left is the Before-launch checklist in `docs/runbook.md`: create `ezdraft-prod`, switch off auto-assign of the production domain, move the Production keys, first real release. | The launch checklist and the first release | Josh |
| EZD-141 SET LOCAL warning during sign-in | Hold still valid. Upstream issue supabase/auth#2852 is still open, last touched 2026-10-24 (read with `gh` today). The repo is on the same Supabase CLI as when the bug was seen (`supabase` 2.121.0 in `package.json` and `docs/architecture.md`), and `supabase/config.toml` still sets the `before_user_created` hook that triggers it. Nothing can be built. | A fixed Auth release, then a CLI upgrade ticket, then this ticket's log test | Supabase; then the loop |
| EZD-393 pan-row test waits under load | Obsolete. Its AC counts "5 counting lane gates" (Q-0748), a measure of the old launcher; it has no question; `vault/build/loop.log` holds no `pan.test` failure since build v3 began. Same class as the 26 old-machinery tickets Josh retired on 2026-11-23. Branch `t/EZD-393` keeps its test commit. | Mark `retired` in `holds.json`. If the test fails again, a new flaky-test ticket in the v3 form | Overwatch (covered by Josh's 2026-11-23 "retire them"; no new question) |
| EZD-1020 AR editing | Hold no longer valid: it should be retired. `vault/spikes/EZD-1018.md` says no-go for editing (Safari on iPhone and iPad has no WebXR AR, and AR Quick Look sends back only a button tap). Q-0777 already decided what a no-go means, and `vault/spec/non-goals.md:23` already lists AR editing as v2 with "EZD-1020 is retired". Only `holds.json` still says `held`. The no-go rests on vendor docs; no device was used. | Change the entry to `retired` | Overwatch. Josh's part is the device check of AR viewing (AC-EZD-1019-1), not this ticket |
| EZD-1120 Local worker: real runner | Hold still valid. No GPU machine, no model chosen, and its AC is "Defined when the model is chosen". The protocol and worker program (EZD-1104a, EZD-1104b) are built; renders use the cloud until then. | A GPU machine, Josh's test on it and his model pick; then real ACs | Josh |

## Open questions for Josh

No question in `vault/questions/*-for-josh.md` is unanswered. Every id in a "decisions needed" section has a row in the decisions files except Q-0544 and Q-0601, which agents settled as build-system fixes. The one row still marked `open` in `QUESTIONS.md`, Q-0717, is stale (EZD-111, 116, 125 and 130 are all built; the last run said the same); close it.

New from this audit:

- **D1 (design/UI). The "Create change orders" switch.** It sits in Users + permissions with the line "Draft and send to EZ Binder", and nothing in v1 uses it. (a) Remove it until EZ Binder is connected (recommended; the switch count becomes 36); (b) keep it and make it the right to download a Scope PDF; (c) leave it.
- **D2 (design/UI). Wording to confirm.** 351 wording rows have been added since your approval of 2026-11-23 (Q-0803), in 404 ticket files; they are collected a screen at a time in `vault/build/wording-for-josh.md`. Nothing waits on them.
- **D3 (design/UI). Sheet rail buttons (G12).** The drawing shows Title block, Symbol key and Viewport on the sheet rail; they work today from Settings and the left panel. (a) Add the three rail buttons as drawn (recommended); (b) leave them where they are.
- **D4 (design/UI), minor, from builder notes:** draw winder and spiral stairs as their own symbols or keep the straight flight; show the editor's initials on a locked project card; a separate "Draft" badge on the Sheets screen beside the watermark.

Not design, and only Josh can do them:

- The live render trial and the provider and default model pick (Q-0918). Phases 36 to 38 are built on stand-ins; it needs the provider keys.
- The device check of AR viewing on an iPad or iPhone (AC-EZD-1019-1; steps in `spikes/EZD-1018-ar/README.md`).
- Supabase dashboard: set the emailed code length to 8 on the hosted project (until then the app accepts 6 or 8, `assumptions/EZD-2030.md`), and the captcha and rate-limit check he said he would do.
- Stripe account, two prices and keys (billing and sign-up stay off); 2 or 3 architect DXFs and a supplier 2020 export for the field checks; the terms of service text; a GPU machine test (EZD-1120); the Before-launch checklist (EZD-003).

## Recommended, not applied (read-only audit)

Queue G1 and G2 first: G1 is the permit set itself. Then G3 to G9. Mark EZD-393 and EZD-1020 `retired` in `holds.json`. Close Q-0717. Triage G15 in one pass. Ask Josh D1 and D3 before G12 and G13 are ticketed.
