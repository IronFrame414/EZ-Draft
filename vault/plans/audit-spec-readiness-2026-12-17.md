# Spec readiness audit of the finished system, 2026-12-17

Read-only audit, rerun of `audit-spec-readiness-2026-12-11.md` with the same method (built code checked against the spec and Josh's decisions). Nothing was built, committed or pushed; this file is the only file written. The gate, e2e, database tests, Docker and servers were not run, so every finding comes from reading files. Written by one agent. develop moved during the run (eec6df5e1 to 1ef4c9dc1, overwatch commits only); ledger counts are as of a6cee9d9e.

Josh delegated all design, UI and wording decisions to Claude on 2026-12-17 (`vault/spec/decisions/process.md:140`), so each item that needs a call carries a firm recommendation, the option closest to the mockup and spec.

## Coverage: what was checked, and how deeply

| Check | Scope | Depth |
| --- | --- | --- |
| Ticket ledger | all 1,013 tickets (`tickets.json`, `state.json`, `holds.json`) | every ticket, by script |
| Every AC of a done ticket is named in a test | 2,819 ACs (`scripts/conventions/ac-trace.mjs --json`, a read-only report) | by script |
| Each 2026-12-11 finding (G1 to G15, D1 to D4, holds, Q-0717) | all | the fixing ticket found, then the code read at the lines cited below. "Fixed" means the code that does it is there; no test was run |
| Builder notes of tickets EZD-2088 to EZD-2162 | 73 files | every Open row of the 17 product tickets read (2109 to 2121, 2145 to 2148, 2155); the rest by keyword |
| Builder notes of phases 3 to 10 (the half not read on 2026-12-11) | 63 rows matching "not built", "no ticket", "left for a later", "not wired" | all 63 read; 12 followed into the code |
| "Flagged for the overseer" rows | all 7 in `vault/build/assumptions/` | each traced to a ticket or listed below |
| Decisions cited by a ticket, plan, note, code or docs | 423 ids found in table rows of `vault/spec/decisions/` | by script: 17 uncited, one of them new (Q-0930, "no ticket in v1") |
| Events | every event in `app/src/lib/events/registry.ts` | by script: all have an emitter except the four marked `notInV1` |
| Permission keys | all 37 in `catalog.ts` | by script: each is used outside the catalog and the switch list |
| Defaults registry keys read by something | 54 keys | by script: all read except `units_display` (fixed in v1, S15d:15) |
| S13 Controls table and the S13 board's inspector against the code | whole table | read by hand (the permit set screen) |
| Other screens' Controls tables, section 11, 04, 03a/b/f/g, 09a to 09t, mockup boards other than S13 | - | **not done** (as on 2026-12-11; the security, a11y and flaky-test audits cover parts) |

A control left out on a screen other than S13, which no builder wrote down, can still be missing.

## Counts

- 1,013 tickets: 966 done, 39 retired, 3 held (EZD-003, EZD-141, EZD-1120), 5 not built: EZD-2163 (wording review), EZD-2164 to EZD-2167 (2026-12-17 security audits). EZD-2163, 2164 and 2165 were running during this audit (`state.json` `running`). 0 set aside.
- AC trace: 923 of 2,819 ACs are named in no test, in 368 tickets (phases 0 to 10: 882; phase 56: 31; phases 14 to 27: 10). No ticket from EZD-2088 on has an unnamed AC.
- Decisions Q-0924 to Q-0934 (2026-12-11) each have a done ticket, except Q-0930 (decided: no ticket).
- Events not emitted: `change_order.sent`, `customer.synced`, `user.synced` (Q-0190), `translation.approved` (Q-0234), each marked `notInV1` in `registry.ts:32,47,48,97`. Decided, not gaps.

## 1. Status of each 2026-12-11 finding

| # | Finding | Status | Where it is now |
| --- | --- | --- | --- |
| G1 | Permit set PDF leaves out title block values, cover, key, sheet notes | **Fixed** by EZD-2109, EZD-2110, EZD-2111. One part left: manual clouds (N1) | `app/src/server/jobs/pdf-export/write-pdf.ts:97-106`, `:421-422`, `:479-491`; `set-pages.ts:141-153`, `:375` |
| G2 | Accepted supplier cabinets never written | **Fixed** by EZD-2112 | `app/src/server/imports/finish-import.ts:141-144`, `:233-238` |
| G3 | Countertop piece, seam, cutout cannot be deleted | **Fixed** by EZD-2113 | `app/src/lazy/countertops/CountertopsView.tsx:281-297`, `:330` |
| G4 | Duct run cannot be selected, changed, deleted | **Fixed** by EZD-2114 (reshape and delete; kind and size stay read-only, see N15) | `app/src/editor/tools/selection-edit.ts:169-182`; `controller/select.ts:62` |
| G5 | Detail editor annotations and pan | **Fixed** by EZD-2115 | `app/src/editor/details/detail-select.ts:1-3`; `DetailDrawing.tsx:250`, `:688`; `DetailCanvas.tsx:130` |
| G6 | Field task photos cannot be opened | **Fixed** by EZD-2116 | `app/src/app/api/projects/[id]/field-tasks/[taskId]/photos/route.ts:1-2`; `app/src/field-pack/TasksPanel.tsx:38`, `:120` |
| G7 | Catalog spec sheet and texture files thrown away | **Fixed** by EZD-2117; its Storage read scope is tightened by EZD-2164 (running) | `app/src/app/api/catalog/[id]/spec-sheet/route.ts:1`; `texture/route.ts:1`; `server/catalog/catalog.ts:400-415` |
| G8 | Electrical status bar always NEC 2023 / FBC 9th | **Fixed** by EZD-2118 (status bar, Load calc inspector, title block) | `app/src/editor/electrical/ElectricalStatus.tsx:31`, `:51`; `lazy/sheets-screen/sheets-screen-store.ts:406` |
| G9 | PDF export accepted without the responsibility tick | **Fixed** by EZD-2119 | `app/src/app/api/projects/[id]/exports/route.ts:30-31` |
| G10 | Saved view delete gives no warning | **Fixed** by EZD-2120 | `app/src/server/camera-views/camera-views.ts:280-296` |
| G11 | Projects list empty after an offline reload | **Fixed** by EZD-2121 | `app/src/components/projects/ProjectsView.tsx:378`, `:427`, `:450` |
| G12 / D3 | Sheet rail lacks Title block, Symbol key, Viewport | **Fixed** by EZD-2146 (Q-0932). Older rail icons still differ from the board (N12) | `app/src/lazy/sheets-screen/SheetRail.tsx:96-104` |
| G13 / D1 | "Create change orders" switch gates nothing | **Fixed** by EZD-2145 (Q-0931): hidden, grants kept | `app/src/lib/permissions/catalog.ts:36` |
| G14 | 924 ACs of old tickets named in no test | **Still open** (923 now). No ticket; optional tooling work | `scripts/conventions/ac-trace.mjs` output |
| D2 | 351 wording rows to confirm | **Closed**: wording review done under the 2026-12-17 delegation; EZD-2163 (running) applies its eleven changes | commit eec6df5e1 |
| D4 | Winder and spiral symbol; initials on a locked card; Draft badge | **Closed** by Q-0934; initials built by EZD-2148 | `vault/spec/decisions/05-screens.md:197` |
| Holds | EZD-393, EZD-1020 to be retired | **Done** (both `retired`, 2026-12-11) | `vault/build/holds.json:197-203`, `:229-235` |
| Q-0717 | Stale open question | **Closed** (`answered-agent`; no `open` row left) | `vault/questions/QUESTIONS.md:12` |

G15 (builder notes, one line each on 2026-12-11):

| G15 item | Status |
| --- | --- |
| Supplier PDF pages not drawn | **Fixed earlier**: `app/src/lazy/supplier-pdf/index.ts` draws them; the "not shown here yet" text is gone from the catalog |
| Electric utility point has no Circuit or GFCI control | **Fixed earlier**: `app/src/editor/inspector/kinds/electric-point.tsx:2-16` |
| Crew's "New field pack issued" email English only | **Fixed earlier**: sent in the crew member's language, `app/src/server/jobs/handlers/notification-email.ts:78-82` |
| Winder and spiral stairs draw straight | **Decided** (Q-0934): keep in v1 |
| New reference version needs Edit model | **Open**: N7 |
| Markup offline; `edit_lock.offline` never set | **Open**: N14 |
| Tile box count ignores the item | **Open**: N6 |
| Client Rev N shows as "Version N" | **Open**: N9 |
| Checklist load calc row reads "E2.0" | **Open**: N8 |
| Late backup pill | **Open**: N13 |
| "Edit in Detail" on the edge profile library; zone left stored after its room is deleted; several cabinet boxes edited at once | **Open, low**, not ticketed: N15 |
| Inspector Status select 26 px on touch | Left to the a11y audit (EZD-2132 covered the office touch targets; not re-measured here) |

## 2. New gaps

Severity is how much it hurts a real job. "Verified" means the code was read in this run.

### N1. Manual revision clouds do not print in the permit set PDF. Medium. Verified.

Where: S13 Controls "Rail: Revision cloud | Manual cloud" (`vault/spec/sections/screens/S13-sheets-key-issue.md:35`); 08 Boca Raton "revised areas clouded" (`08-import-and-export.md:53`). The PDF's clouds come from `printedClouds`, which makes automatic clouds around changed objects only (`app/src/lib/sheets/revision-clouds.ts:162-176`). `sheetClouds`, which adds the manual clouds and the clouds around changed sheet notes, is called only by the Sheets preview (`app/src/lazy/sheets-screen/sheets-screen-store.ts:1075`). The builder flagged it for a ticket that was never written (`vault/build/assumptions/EZD-2111.md:10`).

Fix: in the page builder (`set-pages.ts`, where `notesOf` already adds the sheet notes) add each sheet's manual clouds and the automatic clouds around its changed notes from `sheetClouds`, drawn by the existing revision-cloud PDF code, so the issued PDF and the client sheet images match the preview. ACs: a manual cloud drawn on A1.0 during Rev 1 prints on A1.0 with its delta 1 at the place the preview shows; a cloud hidden for the revision does not print; a Rev 0 PDF prints none with a delta.

### N2. The Sheets inspector lacks the Sheet size, Title block and Key rows the board draws; a set's size cannot be changed. Medium. Verified.

Where: S13 Controls "Sheet size toggle 24x36 / 11x17 | Inspector" and "Title block readout | Inspector | 'Company standard'; Edit link opens title block fields" (`S13-sheets-key-issue.md:51-52`); board `vault/mockups/html/project/S13Sheets.dc.html:364-368` (Sheet size 24 × 36 / 11 × 17, Title block Company standard, Key Every sheet / Cover only, Output). The built inspector holds the checklist, Output, the revision log and Issue only (`app/src/lazy/sheets-screen/SheetsInspector.tsx:26-31`). No control writes a set's size: the client set is always 11x17 (`app/src/lib/sheets/sheet-set.ts:143-149`), though `vault/build/assumptions/EZD-726.md:13` says it "may be 24x36". Key placement is reachable only from the rail menu added by EZD-2146.

Fix: add the three rows above Output as drawn. Sheet size: on the client set the toggle writes the set's size (Edit model and the lock); on the permit set 24 × 36 is on and 11 × 17 is disabled with the reason (the schema fixes permit sets at 24x36). Title block: "Company standard" with an Edit link to Settings > Title block for holders of that permission. Key: the same Every sheet / Cover only setting the rail's Symbol key menu writes. Text is the board's; no new wording.

### N3. The symbol key never lists abbreviations. Low to medium. Verified.

Where: 09h "each set shows only the symbols and abbreviations used" (`09h-sheets-and-revisions.md:10`); S13 "Key: only symbols and abbreviations actually used" (`S13-sheets-key-issue.md:94`). The company abbreviation library exists (`app/src/server/libraries/libraries.ts:46`) but nothing under `app/src/lazy/sheets-screen/` or `app/src/lib/sheets/` reads it; the key lists symbols only (`sheet-key.ts:79-86`), and the builders left it to "the notes and keynotes tickets", which did not add it (`vault/build/assumptions/EZD-2110.md` rows "Abbreviations in the key").

Fix: under the key's symbols add an ABBREVIATIONS list: each library abbreviation that appears as a whole word in the sheet's (or, for a cover-only key, the set's) text notes, keynotes, callout labels, schedule cells and device tags, with its meaning, in the preview and the PDF from the same function. ACs: a keynote "GFCI at island" lists GFCI once; removing the note removes the row; an abbreviation used nowhere is not listed.

### N4. On a two-floor project every plan sheet's key lists the lowest floor's symbols. Low. Verified.

Where: `app/src/lazy/sheets-screen/sheet-key.ts:82` (`resolveOpenFloor(objects, null)`), carried into the PDF (`vault/build/assumptions/EZD-2110.md` row "On every sheet: which floor's symbols", `EZD-703.md:24`). Spec: key shows what is used (`09h-sheets-and-revisions.md:10`).

Fix: key each sheet from the floors and status views its own viewports draw, in the preview and the PDF. ACs: a second-floor plan sheet with a ceiling fan only on floor 2 lists the fan; the first-floor sheet does not.

### N5. The Cabinet library's Saved tab is always empty and a box has no "Save as group". Low to medium. Verified.

Where: S04 Controls "Tab: Saved | Lists saved groups / runs from the company library; drag to place a copy" and "Right-click box | Context menu: Swap box, Duplicate, Delete, Save as group" (`S04-cabinet-run-elevation.md:34`, `:58`). The tab shows "No saved groups yet" whatever the library holds (`app/src/lazy/cabinet-run/CabinetLibrary.tsx:104-109`); the box menu has Swap, Duplicate and Delete only (`app/src/lazy/cabinet-run/CabinetRunView.tsx:610-619`). The saved-group library itself was built for the plan editor (EZD-233, `app/src/app/api/saved-groups/route.ts:1`).

Fix: add Save as group to the box menu (the selected boxes, or the whole run), stored through the existing saved-groups route with the existing dialog; list cabinet groups on the Saved tab; a drag onto a wall or run places an independent copy. Edit model and the lock to save and place; RLS is the library's own (no new table).

### N6. Tile box counts ignore the catalog item's coverage per box. Low. Verified.

Where: 09i "Boxes = SF / the catalog item's coverage per box ... 10 SF per box when the item has none" (`09i-takeoff.md:10`). No coverage field exists on a catalog item; every count uses the company default `tile_box_coverage` (`app/src/lib/defaults/registry.ts:569`; `vault/build/assumptions/EZD-1611a.md:15`, "a follow-up with no ticket").

Fix: add an optional "Coverage per box (SF)" to tile catalog items (form, table column, validation), and have the takeoff use the item's value when the tile layout's finish has one, else the company default.

### N7. Uploading a new version of a reference needs Edit model as well as Upload references. Low. Verified.

Where: S11 Permissions "Upload reference, upload new version, Accept/Keep revision: Upload references" (`S11-architect-dxf-reference-markup.md:15`, `:110`). The file goes through `POST /api/projects/[id]/source-files`, which checks `edit_model` only (`app/src/app/api/projects/[id]/source-files/route.ts:45-48`); `vault/build/assumptions/EZD-908.md:28` left it to a follow-up.

Fix: the source-file start, complete and link routes accept Upload references for a DXF reference upload (kind reference) and keep Edit model for every other kind; a route test for a member with Upload references and without Edit model.

### N8. The issue checklist's load calc row always says "E2.0". Low. Verified.

Where: `app/src/server/messages/catalogs/en.ts:6562-6564` hold "E2.0" in the text; `app/src/lazy/sheets-screen/IssueChecklist.tsx:75-78` passes no sheet number. On a two-floor set the panel sheet is E3.0 (`vault/build/assumptions/EZD-708c.md:27`).

Fix: pass the set's panel sheet number as `{sheet}` (as the "Add to {sheet}" button already does, `en.ts:5446`); the board's one-floor text stays "E2.0 · NEC 2023 · 200 A service OK".

### N9. A client send after Rev 0 still reads "Version N" on the project card, the Versions panel and share links. Low. Notes and message catalog only.

Where: S13 "pre-permit client sends are 'Version N'; Rev 0 at permit issue; changes after that are ... Rev 1, 2" (`S13-sheets-key-issue.md:93`). `vault/build/assumptions/EZD-719.md:22` says the checkpoint behind a client Rev N is not renamed; the project card has only a Version text (`en.ts:3147`), while the client page already has `client.rev_sent` (`en.ts:6762`).

Fix: where a sent checkpoint belongs to a permit revision, show "Rev {n}" on the project card, the Versions panel row and the share link row, from the revision number the send already stores.

### N10. `reference.uploaded` is never written. Low. Verified.

Where: S11 Events "reference.uploaded (new)" (`S11-architect-dxf-reference-markup.md:98`). The registry has `reference.version_uploaded`, `version_accepted` and `layer_converted` only (`app/src/lib/events/registry.ts:63-67`); `vault/build/assumptions/EZD-922a.md:24` records the miss.

Fix: register the event (internal) and write it when a first reference upload is queued, with the reference id and file kind; an event-log test.

### N11. The uploader is not told when an import is ready to review. Low. Verified. Needs a decision.

Where: 07 "Detection finishing is import.ready (new): Import review can open and the uploader is notified" (`07-hooks-events-and-integrations.md:48`). The job emits the event (`app/src/server/jobs/handlers/import.ts:273`) but the notification kinds are a fixed list with no import kind (`app/src/lib/notifications/kinds.ts:10-23`; Q-0425; `vault/build/assumptions/EZD-313.md:18`).

Recommendation: add one in-app kind, "Import ready to review", sent to the uploader with a link to Import review; no email (an import takes minutes and the member is usually still in the app). It follows the spec sentence and adds one row to My profile > Notifications in the existing style.

### N12. Three older sheet rail icons differ from the board. Low. Notes only. Needs a decision.

Where: board `S13Sheets.dc.html:60` row of rail buttons; app uses `front_hand`, `sort`, `radio_button_checked` for Pan, Keynote, Callout (`app/src/lazy/sheets-screen/SheetRail.tsx:51-55`) where the board has `pan_tool`, `format_list_numbered`, `near_me` (`vault/build/assumptions/EZD-2146.md:22`).

Recommendation: use the board's three icons (the mockup is the decided look); add them to the icon sprite from the pinned commit as EZD-2146 did.

### N13. A late backup shows no "Older than its schedule" pill. Low. Notes only. Needs a decision.

Where: `vault/build/assumptions/EZD-135b.md:15`: no rule says when a copy is late, so the pill was not built.

Recommendation: a copy is late when the newest one is older than twice its schedule (48 hours for the daily backup); System status then shows the amber pill "Older than its schedule" on that row. This matches the 6-hour-alert style already used for the loop and needs no new screen.

### N14. Markup cannot be made offline. Low. Verified. Needs a decision.

Where: S11 States "Offline: edits saved on device and synced (Round 13); upload and export need network" (`S11-architect-dxf-reference-markup.md:88`). Built: "offline every markup tool is off" (`app/src/lazy/reference/MarkupLayer.tsx:7`; `vault/build/assumptions/EZD-907.md:19`). `edit_lock.offline` is only ever set false (`supabase/migrations/20261116140001_create_edit_lock_functions.sql:191-199`, `:717`).

Recommendation: build it as the spec says, at low priority: markup add, move and delete made offline by the lock holder go into the existing offline outbox (`app/src/lib/outbox/`) and sync on reconnect; comments stay online. Leave `edit_lock.offline` alone unless that ticket needs it.

### N15. Recorded by builders as left out, low, not re-checked in code

One line each, no ticket found by title. None blocks a permit set.

- The DXF export of sheets does not draw sheet notes or manual clouds (`vault/build/assumptions/EZD-2111.md:11`; 08 "Model and sheets as DXF", `08-import-and-export.md:33`). Plain fix with N1.
- The Selections PDF menu item is not disabled ahead of the press for a member without See sell prices; the route refuses and the menu says why (`EZD-2147.md:17-19`, against AC-EZD-2147-2 "hides or disables"). Needs a decision; recommendation: accept as built (the money rule holds at the route and in Storage, `supabase/migrations/20261213150001_selections_pdf_sell_prices.sql`).
- The detail editor header's Plan tab is a plain link and reloads the app (`EZD-2159.md:16`). Plain fix: route it through `appNavigate`.
- A duct run's kind and size cannot be changed after it is placed; the inspector is read-only (`EZD-2114.md` row "What the duct run inspector does"). Plain fix: make Supply / Return and the size editable in the inspector.
- Import review cannot mark an imported cabinet New; all are written Existing (`EZD-2112.md:9`). Matches 06 W2 step 5; no ticket needed.
- A6.0 draws the RCP with the default ceiling checks, not the company Defaults (`EZD-708a.md:23`); the fixture schedule's catalog column prints "Linked", not the item (`EZD-708a.md:21`). Plain fixes.
- No notification kind, and nothing else, from the G15 leftovers: "Edit in Detail" on the edge profile library (`EZD-1617.md:14`); a switching zone stays stored after its room is deleted (`EZD-510.md:16`); several cabinet boxes cannot be edited at once (`EZD-406.md:12`); a detail cannot be cut from an elevation (`EZD-811.md:14`); the detail library starts empty (`EZD-817.md:16`).

## Held tickets

| Ticket | Verdict |
| --- | --- |
| EZD-003 Hosting and subdomain | Hold still valid: waits on Josh's Before-launch checklist and first real release (not delegated: Vercel, DNS, keys) |
| EZD-141 SET LOCAL warning | Hold still valid: supabase/auth#2852 is still open, last touched 2026-10-24 (read with `gh` today); the repo is still on `supabase` 2.121.0 (`package.json:41`) |
| EZD-1120 Local worker: real runner | Hold still valid: no GPU machine or model pick (Josh's) |

Still only Josh's (not delegated): the live render trial and provider pick (Q-0918); the AR device check (AC-EZD-1019-1); the hosted Supabase Auth settings (code length 8, captcha; `vault/questions/audits-2026-12-17-decisions.md:9`); Stripe account and keys; architect DXFs and a supplier 2020 export for field checks; the terms of service text; the launch checklist.

## 3. Final table

| # | Finding | Kind | Fix or recommendation |
| --- | --- | --- | --- |
| N1 | Manual revision clouds (and clouds on changed notes) not in the PDF or client images | PLAIN FIX | Page builder adds `sheetClouds` output; DXF gets the notes and clouds too |
| N2 | Sheets inspector lacks Sheet size, Title block, Key rows; set size cannot change | PLAIN FIX | Add the three rows as the S13 board draws them |
| N3 | Symbol key lists no abbreviations | PLAIN FIX | ABBREVIATIONS list of library entries used on the sheet or set |
| N4 | Sheet key uses the lowest floor on every plan sheet | PLAIN FIX | Key from each sheet's own viewports |
| N5 | Cabinet library Saved tab empty; no Save as group on a box | PLAIN FIX | Reuse the saved-groups library |
| N6 | Tile boxes ignore per-item coverage | PLAIN FIX | Coverage per box field on tile items |
| N7 | New reference version needs Edit model | PLAIN FIX | Source-file routes accept Upload references for reference DXFs |
| N8 | Checklist load calc row hard-codes "E2.0" | PLAIN FIX | Pass the panel sheet number |
| N9 | Client Rev N shown as "Version N" on card, Versions, share links | PLAIN FIX | Show "Rev {n}" where the send is a permit revision |
| N10 | `reference.uploaded` never written | PLAIN FIX | Register and emit |
| N15 | Detail header Plan tab reloads; duct kind and size read-only; A6.0 default checks; "Linked" column | PLAIN FIX | One small bundle |
| G14 | 923 old ACs named in no test | PLAIN FIX (optional tooling) | Trace report per old ticket; tests only where none covers a product AC |
| N11 | Uploader not notified when an import is ready | NEEDS A DECISION | Add in-app kind "Import ready to review", no email |
| N12 | Pan, Keynote, Callout rail icons differ from the board | NEEDS A DECISION | Use the board's icons |
| N13 | No late-backup pill | NEEDS A DECISION | Late = older than twice its schedule; amber "Older than its schedule" |
| N14 | Markup cannot be made offline | NEEDS A DECISION | Build through the existing outbox, low priority |
| N15 | Selections PDF item not disabled ahead of the press | NEEDS A DECISION | Accept as built; route and Storage refuse |

Recommended order, not applied: N1 and N2 first (the permit set and its screen), then N3 to N10, then the N15 bundle. No 2026-12-11 finding with a ticket is still open.
