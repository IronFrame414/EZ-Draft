# Spec readiness audit of the finished system, 2027-01-02

Read-only rerun of `audit-spec-readiness-2026-12-17.md` with the same method (built code checked against the spec and Josh's decisions), on develop at e5aca5ba8. Nothing was built, committed or pushed; this file is the only file written. The gate, tests, builds, servers, Docker and the database were not run and no network call was made, so every finding comes from reading files. Written by one agent.

Most depth went to the 2.5D model work (EZD-3001 to EZD-3157) against `vault/spec/additions/2026-12-19-model-2-5d-build-spec.md` ("build spec" below) and the "Decisions after the audit" table of `2026-12-19-model-2-5d-audit.md` ("audit table"). No product decision is recorded after that table (the only later row in `vault/spec/decisions/` is the 2026-12-20 process row on CI).

"Confirmed" means the code was read in this run. "Notes only" means a builder's note says it and the code was not opened.

## Coverage

| Check | Scope | Depth |
| --- | --- | --- |
| Ticket ledger | all 1,241 tickets (`tickets.json`, `state.json`, `holds.json`) | every ticket, by script |
| Every AC of a done ticket is named in a test | 3,707 ACs (`scripts/conventions/ac-trace.mjs --json`) | by script |
| Each 2026-12-17 finding (N1 to N15, G14) | all | the fixing ticket found, then the code opened at the lines cited in section 1. No test was run |
| Removed things: RCP sheet and scope box, mechanical and equipment schedule sheets, mounting heights on plan sheets, supplier names on sheets | sheet set, sheet modules, PDF page builder, English message catalog | searched and read; the PDF itself was not produced |
| 2.5D tickets against the build spec and audit table | 166 tickets | builder notes read row by row for 27 tickets (3029, 3031, 3033, 3034, 3038b, 3053, 3054, 3057, 3071, 3072, 3083, 3085, 3092, 3100, 3112 to 3114, 3129, 3130, 3142, 3144 to 3147, 3149, 3152, 3153, 3155); 14 claims followed into the code; constants spot-checked (snap, mounting heights, 10" stacking, shortcuts, golden numbers) |
| Builder notes of EZD-2163 and up | 231 files, 1,634 rows | every row matching "not built", "no ticket", "left for", "follow-up", "not yet", "not wired", "for now" and similar (about 70 product rows) read; the other rows only for the 27 tickets above |
| Screens against mockups, Spanish catalog, worker Blender script, performance budgets, hosted settings | - | **not done** |

A choice against the spec that a builder wrote down in plain words with none of the searched phrases, in a ticket outside the 27, can still be missing from this report.

## Counts

- 1,241 tickets: 1,199 done, 39 retired, 3 held (EZD-003, EZD-141, EZD-1120). Nothing running, set aside or waiting.
- AC trace: 966 of 3,707 ACs are named in no test (26 more are skipped as field checks). 926 are in 369 tickets before EZD-2088 (G14, unchanged in kind). 40 are in 12 test-stability and build-loop tickets (EZD-2203, 2205, 2208 to 2211, 2213, 2214, 2216 to 2218, 2221). All 591 ACs of the 166 2.5D tickets are named in a test.
- Sample kitchen golden test holds the spec's eight numbers, entered as 145 1/2" x 169 1/2" inside (`packages/geometry/src/takeoff/sample-kitchen.golden.test.ts:12-23`, `:102-107`). Confirmed.

## 1. Status of each 2026-12-17 finding

All have a done ticket and the code is there. Confirmed at the lines shown.

| # | Finding | Status | Where |
| --- | --- | --- | --- |
| N1 | Manual clouds not in PDF, client images, DXF | Fixed, EZD-2174 | `app/src/lib/sheets/revision-clouds.ts:209-219`; `server/jobs/pdf-export/revision-print.ts:9`; `server/jobs/dxf-export/write-dxf.ts:50` |
| N2 | Sheets inspector rows, set size | Fixed, EZD-2175 | `app/src/lazy/sheets-screen/SheetsInspector.tsx:9` |
| N3 | Key lists no abbreviations | Fixed, EZD-2176 | `app/src/lazy/sheets-screen/sheet-key.ts:9-13` |
| N4 | Key uses lowest floor | Fixed, EZD-2177 | `sheet-key.ts:15-18` |
| N5 | Cabinet library Saved tab | Fixed, EZD-2178 | `app/src/lazy/cabinet-run/CabinetLibrary.tsx:82`, `:540` |
| N6 | Tile coverage per box | Fixed, EZD-2179 | `app/src/components/catalog-drawer/add-product-fields.ts`; `server/jobs/handlers/takeoff-snapshot.ts` |
| N7, N10 | Upload references permission; `reference.uploaded` | Fixed, EZD-2180 | `app/src/app/api/projects/[id]/source-files/route.ts:49-53`; `lib/events/registry.ts:220` |
| N8, N9, N15 bundle | Checklist sheet number, Rev N, duct kind and size, Plan tab | Fixed, EZD-2181 | `lazy/sheets-screen/IssueChecklist.tsx:72`; `server/messages/catalogs/en.ts:3319`, `:5078`, `:5551`; `editor/details/DetailEditor.tsx:207` |
| N11 | Import ready notification | Fixed, EZD-2182 | `lib/notifications/kinds.ts:24` |
| N12 | Rail icons | Fixed, EZD-2183 | `lazy/sheets-screen/SheetRail.tsx:52-56` |
| N13 | Late backup pill | Fixed, EZD-2184 | `en.ts:3253` |
| N14 | Markup offline | Fixed, EZD-2185 | `lazy/reference/MarkupLayer.tsx:8-10` |
| G14 | Old ACs named in no test | **Still open**, 966 now | `ac-trace.mjs` output |

## 2. Removed things

| Removed thing | Result |
| --- | --- |
| RCP sheet | Gone from the sheet set, preview and PDF; a saved set's A-6 is dropped on open (`app/src/lib/sheets/rcp-sheet-removed.ts:9-40`). Confirmed |
| RCP scope box | Gone: `SCOPE_TRADES` is electrical, plumbing, mechanical (`app/src/lib/projects/new-project.ts:19`). Confirmed |
| Mechanical and equipment schedule sheets | Gone (`app/src/lib/sheets/trade-sheets.ts:24-26`, `:102-105`; `app/src/lazy/mechanical-sheet` does not exist). The Mechanical scope box and layer stay, as EZD-3091 says. Confirmed |
| Mounting heights on plan sheets | Gone: only E-1 and X-1 draw device marks, both with `heightNotes: false` (`app/src/lazy/electrical-sheet/index.ts:79`, `lazy/custom-sheet/index.ts:50`). No "AFF" or height label in any plan sheet module. Confirmed |
| Supplier names on sheets | Gone: the finish schedule carries no link, supplier, lead time or price (`app/src/lib/sheets/finish-schedule.ts:9`, `:47`; `server/jobs/pdf-export/set-pages.ts:253`); no supplier, vendor or line name in the sheet modules or cabinet schedule. Confirmed by search; the PDF text was not produced |
| Leftover names | See R10: one screen text still says "Reflected ceiling plan" |

## 3. New gaps

### R1. No screen can connect a render worker, so no render can be made. High. Confirmed.

Spec: build spec :468-472 (flow of one render), :477 "Runs on the Mac to start", :480 "When no worker is online, jobs wait in the queue and the UI says so"; audit table :181 (AI render code left switched off).

Code: every client render is now a bundle render that only a worker can claim (`vault/build/assumptions/EZD-3144.md:9`). The only control that issues a worker's connect token is the worker card (`app/src/components/settings/render-models/WorkerCard.tsx:94`), mounted only by `RenderModelsForm.tsx:537`, which is mounted only by the Settings Render models page. That page answers not found while AI client renders are off (`app/src/app/(office)/settings/render-models/page.tsx:26`), which is the default and the production state. The builder recorded it: "the worker card has no screen then ... needs a home on another Settings page in a later ticket" (`vault/build/assumptions/EZD-3149.md:13`). No ticket exists.

The gap: with the switch off, an owner has no way in the app to get the token the Mac worker's `connect` needs, see the worker's status, or revoke it. Every render waits with "No render worker is online."

Fix: move the worker card, its status line and Revoke to a Settings page that stays when AI renders are off (a "Render worker" section, same permission as today), linked from the Render view's waiting note. ACs: with `AI_CLIENT_RENDERS` unset the section shows, issues a token, shows the heartbeat and GPU label, and revokes; the Render models page stays not found.

### R2. An appliance space placed with the Cabinet tool creates no circuit, supply or drain, and draws no symbol on E-1 or P-1. Medium. Confirmed.

Spec: build spec :150 "a dishwasher adds a dedicated circuit and a supply and drain", :293, behavior test 8 (:594); audit table :194 (items each appliance creates "when placed"); sample model :568 has DW24, RNG30 and REF36 in the cabinet runs.

Code: `createdItems` has one caller, the catalog drawer's drop of an appliance fixture (`app/src/editor/catalog/catalog-place.ts:304`). The Cabinet tool (Plan and Elevation) places DW24, RNG30 and REF36 as plain boxes. The seed stores the link from each space to its appliance "so placing the space can find its appliance" (`supabase/migrations/20261222090000_standard_appliances.sql:12`), and nothing reads it. Builder notes say so (`vault/build/assumptions/EZD-3034.md:17`, `EZD-3083.md:9`: the sample kitchen's DW24 "stays as it draws today, gray on E-1 and P-1").

The gap: the dishwasher the user draws in the cabinet run is not the dishwasher that makes the circuit. To get test 8 the user must also drag a separate Dishwasher item from the catalog drawer onto the same spot.

Fix: when the Cabinet tool places an appliance-group box, find the appliance whose `install_specs.space` is the box's code (RNG30 has two: electric by default, gas as a choice in the inspector), create its items with the box's id as `sourceCabinetId`, and draw its E-1 and P-1 symbols from that item. Moving or deleting the box moves or deletes them, one undo step. ACs: the sample kitchen's DW24 gives one dedicated circuit, one supply and one drain; E-1 shows the dedicated-circuit symbol and P-1 the tag at the box.

### R3. Catalog "takeoff items" never reach the takeoff, and a catalog item's box type is never sent. Medium. Confirmed.

Spec: build spec :149 "Takeoff items it adds", :388 "Electrical boxes: one per device by box type".

Code: the columns are stored and validated (`app/src/lib/catalog/creates-takeoff.ts`), but no file under `packages/geometry/src/takeoff` or the takeoff screen reads `takeoffItems`. `boxTypeByItemOf` (`creates-takeoff.ts:110`) has no caller; the live takeoff and the sent-version snapshot build their settings without it (`app/src/lazy/takeoff-screen/live-takeoff.ts:138-139`, `app/src/server/jobs/handlers/takeoff-snapshot.ts:145`), though the engine accepts it (`packages/geometry/src/takeoff/counts.ts:62`, `:840`). Builder note: `vault/build/assumptions/EZD-3111.md:13`.

Fix: the live takeoff and the snapshot job load `id, takeoff_items` for the catalog items the model links, pass `boxTypeByItem`, and add one line per takeoff item (name, unit, quantity times the number placed, Demo left out). ACs: an item with takeoff item { "Trim kit", EA, 1 } placed twice gives a 2 EA line; an item whose takeoff items name a fan-rated box counts there.

### R4. Code checks do not see dedicated or floor receptacles. Medium. Confirmed.

Spec: build spec :116 (device types), :402 "Appliances and the circuits they create" are exposed to rules.

Code: the rules' receptacle sets hold `receptacle_duplex`, `receptacle_240v` and `receptacle_gfci` only (`packages/geometry/src/code-check/rules/nec-240-410-3/nec.ts:67`; `code-check/fields/helpers.ts:49`). No file under `code-check` names `receptacle_dedicated` or `receptacle_floor`. Builder notes left it to "the ticket that places them" (`vault/build/assumptions/EZD-3009.md:12`, `EZD-3120.md:10`); the placing tickets did not widen the sets.

The gap: the dedicated receptacle every placed appliance creates, and any floor receptacle, pass every receptacle rule unread (protection, location, count).

Fix: add both kinds to the two sets and review each rule that reads them against its catalog check text (calc-auditor), with one test per rule that changes. Where a rule's text does not apply to a floor or single-appliance receptacle, leave it out of that rule by name.

### R5. The sheet legend shows a different symbol from the one drawn for six device kinds, and has no row for catalog symbols. Medium. Confirmed.

Spec: build spec :338 "Legend on discipline sheets: each symbol used on the sheet, its name and count".

Code: the key draws GFCI, dedicated and floor receptacles as the duplex glyph and the sconce, pendant and ice maker box as a plain circle (`packages/geometry/src/drawing/symbol-key.ts:236-240`), while the plan and sheets draw their own marks (`drawing/symbols.ts:216`, `:223`, `:250`, `:265`, `:290`). The dedicated-circuit symbol and the supply-and-drain tag a catalog item draws get no legend row or count (`vault/build/assumptions/EZD-3087.md:15`). Builder note asked for a follow-up: `EZD-3030.md:16`.

Fix: draw each key swatch from `planSymbol`, and add counted rows for `dedicated_circuit` and `supply_drain_tag`. AC: on E-1 of the sample kitchen every symbol on the plan has a legend row with the same drawing and the right count.

### R6. Settings text still says permit sets are always 24x36. Low to medium. Confirmed.

Decision: audit table :182 "11x17 default, 24x36 option".

Code: "Permit sheet size · 11x17 is client/field only" and "24x36 (ARCH D)" (`app/src/server/messages/catalogs/en.ts:2582-2583`), "Stamped permit sets are always 24x36" (`en.ts:2618`), "ARCH D · 36\" x 24\" · permit sets" (`en.ts:2353`); `submittal_profile.sheet_size` still allows only '24x36' (`supabase/migrations/20261119140000_create_submittal_profile.sql:29`). Builder note: `vault/build/assumptions/EZD-3088a.md:13`. The detail print preview has no Letter size (`EZD-3088b.md:15`, notes only).

Fix: Sheet presets reads "Permit sheet size" with the three sizes and 11x17 as default; the Submittal profiles sentence drops "always 24x36"; a profile's sheet size takes letter, 11x17 or 24x36 (new migration with its RLS test unchanged); add Letter to the detail preview.

### R7. The submittal profile's minimum scale check does not read the scale a plan is fitted to. Low to medium. Notes only, partly confirmed.

Spec: build spec :343 (largest scale that fits), audit table "Spec Q1" (scale drops below 1/4" on letter). The fitted scale is worked out only in the PDF export (`app/src/server/jobs/pdf-export/set-pages.ts:380`); the issue checklist reads each sheet's default 1/4" (`vault/build/assumptions/EZD-3089.md:13`). A plan fitted to 1/8" under a 3/16" minimum is not flagged before issue.

Fix: the checklist's Plan scale row reads the same fitted scale the export uses. AC: a plan that fits only at 1/8" on letter, under a profile minimum of 3/16", shows the Plan scale warning.

### R8. No screen edits a catalog item's drawing and utility data. Low. Confirmed by search. Needs a decision.

Spec: build spec :139-150 (what a catalog item carries), :454 (a catalog the company maintains). Plan symbols, elevation symbol, mounting height, electrical and plumbing data, created items and takeoff items are set only by the seed or the API; no `.tsx` file names those fields. No AC asked for a form.

Recommendation: add one "Drawing and utilities" section to the catalog item form with mounting height, electrical data (VA, volts, dedicated), created items (tick list) and takeoff items; leave symbols seed-only in v1. Build after R2 and R3 so the fields have an effect.

### R9. A company on credits is still quoted a dollar amount for a Blender render. Low. Notes only. Needs a decision.

`vault/build/assumptions/EZD-3145.md:20`: "Still open, owned by no ticket yet". Worth Properties has no billing account and never sees it.

Recommendation: a bundle render uses no credits and shows no "extra" confirm in v1; revisit when a cloud worker has a measured cost (audit table :189).

### R10. Small leftovers. Low. One bundle.

- The Ceiling view's status bar still reads "View: Reflected ceiling plan" (`app/src/editor/ceiling/CeilingShown.tsx:39`; `en.ts:5703`). Confirmed. Fix: "Ceiling".
- Dead message key `office.sheets.group.mechanical` (`app/src/lazy/sheets-screen/SheetsPanel.tsx:49`). Confirmed. Fix: delete with its group.
- The 3D room tag shows whole square feet, not one decimal (`vault/build/assumptions/EZD-3026.md:10`). Notes only.
- The spec's "ceiling fixture" device type has no kind (`EZD-3138.md:10`). Notes only.
- Trim and hardware selections have slots but no shape, so they show in no 3D view or render (`EZD-3137.md:9`; build spec :432-433). Notes only. Accept for v1.
- Job followers not on the shared hook can still miss a job's end (`EZD-2201.md:13`). Notes only.
- `vault/build/holds.json` still lists EZD-1120 as held on a GPU machine; the audit table (:181) says the Blender runner supersedes it and EZD-3142 built that runner. Mark it retired.

### Open with Josh, not a gap

Default height of a receptacle on an island or peninsula side (audit table :193, "Josh to check"). Built at the wall receptacle default, 16" (`vault/build/assumptions/EZD-3054.md:9`). Recommendation: keep 16"; the catalog's NE2-104 text says that under NEC 2023 a receptacle on the side of an island cabinet may not serve the countertop, so it is a general receptacle.

## 4. Tickets not done

42 of 1,241. Tooling track: 24, all retired (21 marked `track: tooling`, plus EZD-328, EZD-355a and EZD-355b, old build-machine tickets with no track mark). The other 18:

**Waits on Josh (1)**

| Ticket | What he must give or do |
| --- | --- |
| EZD-003 Hosting and subdomain | The before-launch steps in `vault/tickets/needs-from-josh.md`: create the production Supabase project, replace the four Vercel Production values that now point at the dev database, add `TENANT1_OWNER_EMAIL` to the GitHub `release` environment, then approve the first real release |

**Waits on an outside service or hardware (1)**

| Ticket | Waits on |
| --- | --- |
| EZD-141 SET LOCAL warning at sign-in | Supabase's fix of supabase/auth#2852 and a CLI release that carries it. Not rechecked today (no network); open on 2026-12-17 |

**No longer needed (16)**

| Tickets | Why |
| --- | --- |
| EZD-1120 Local worker: real runner | Superseded by the Blender Mac runner (EZD-3142). Still recorded as held; see R10 |
| EZD-315 Laser keyboard input | Q-0759, no laser in v1 |
| EZD-642 Commercial load calculation | Q-0767, v2 |
| EZD-732, 740, 741, 742 Mechanical calculations and Manual J | Q-0780, v2 |
| EZD-1020 AR editing | Spike said no-go; v2 |
| EZD-1504 to EZD-1510 Translation review | Q-0234 |

Also Josh's, with no ticket: install Blender 5.2.6 on the Mac, connect the worker (after R1) and run the first real render, which also settles the cloud cost question; the operator's Claude API key, without which hand-sketch layout reading answers "no key" (`vault/build/assumptions/EZD-3155.md:15`); and the older items still unticked in `needs-from-josh.md` (backup bucket, Surface install check, sample job files, terms of service read, hosted sign-in settings).

## 5. Final table

| # | Finding | Severity | Kind | Fix or recommendation |
| --- | --- | --- | --- | --- |
| R1 | No screen connects a render worker while AI renders are off | High | PLAIN FIX | Worker card on a Settings page that stays |
| R2 | Appliance space from the Cabinet tool creates nothing | Medium | PLAIN FIX | Cabinet tool reads the space's appliance and creates its items |
| R3 | Catalog takeoff items and box type never reach the takeoff | Medium | PLAIN FIX | Live takeoff and snapshot load and pass them |
| R4 | Code checks skip dedicated and floor receptacles | Medium | PLAIN FIX | Add both kinds to the receptacle sets, rule by rule |
| R5 | Legend symbol differs from the drawn one; no row for catalog symbols | Medium | PLAIN FIX | Key swatches from `planSymbol`; counted rows |
| R6 | Settings text and profile size still say 24x36 only | Low to medium | PLAIN FIX | New wording, three sizes |
| R7 | Minimum scale check ignores the fitted scale | Low to medium | PLAIN FIX | Checklist reads the fitted scale |
| R10 | Small leftovers, EZD-1120 hold record | Low | PLAIN FIX | One bundle |
| G14 | 966 ACs named in no test | Low | PLAIN FIX (optional tooling) | As on 2026-12-17 |
| R8 | No form for catalog drawing and utility data | Low | NEEDS A DECISION | One form section, symbols seed-only |
| R9 | Credits quote on a Blender render | Low | NEEDS A DECISION | No credits, no confirm in v1 |

Recommended order, not applied: R1 first (renders cannot be used without it), then R2 to R5, then R6, R7 and the R10 bundle. No 2026-12-17 finding with a ticket is still open.
