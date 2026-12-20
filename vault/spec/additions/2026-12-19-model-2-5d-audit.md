# Audit: 2.5D model build spec against the current EZ Draft build

2026-12-19. Spec audited: `vault/spec/additions/2026-12-19-model-2-5d-build-spec.md`.

How it was done: five read-only Fable agents each compared one part of the spec with the code on `develop` (commit 428785f5d). Nothing was run and no file was changed. Findings come from reading code; items marked *unverified* were not opened. No tickets have been filed.

## Summary

The current build already has the plumbing the spec assumes: a versioned model, autosave, undo, a wall tool with typed lengths, feet-and-inch parsing, room detection, a 3D view, vector PDF export, a render job queue with a worker protocol, a code-check engine with the named rules, and a takeoff engine.

The differences are in how the model is shaped and in what is generated from it. About two thirds of the spec is new work or a reshaping of existing work. Seven parts of the build are reversed outright by the spec's decisions.

| Area | Matches | Partial | Missing | Conflicts |
| --- | --- | --- | --- | --- |
| Model data and geometry | 3 | 8 | 4 | 5 |
| Input, editing and UI | 5 | 13 | 9 | 6 |
| Sheets and export | 4 | 6 | 4 | 6 |
| Takeoff and code checks | 8 | 11 | 12 | 4 |
| Selections and rendering | 2 | 9 | 7 | 6 |

Counts are of the audit rows, so they show weight, not exact work.

## The seven reversals

These are places where the build does the opposite of the spec, so code and tests come out, not just go in.

1. **Wall reference line.** Today a wall's stored line is its inside finished face, and a typed 10' is an inside length (`packages/geometry/src/schema/wall.ts:49-54`). The spec stores the centerline, and its test 10 expects a typed 10' x 8' room to measure 115 1/2" x 91 1/2" inside. This changes typed lengths, areas and every offset. See question 1.
2. **Cabinets.** Today a cabinet has no position of its own; it is an entry in a run's ordered list, uppers sit a fixed 18" above the counter, and they are placed in a separate Cabinets screen (`schema/cabinet.ts:77,149-165`; `cabinets/elevation.ts:33,236-239`). The spec gives each cabinet a host wall and an offset, with a base height and a wall-cabinet top set per wall, an override per cabinet, and placement from the plan.
3. **Devices.** Today a device is a free point on the plan with an optional height note and no host wall (`schema/existing-details.ts:173-201`). The spec hosts it on a wall at an offset and a height. Elevation placement, default mounting heights, the over-counter GFCI rule and stacked symbols all depend on this.
4. **Sheet set.** Today: Cover, Existing, Demo, Proposed, Elevations, Details, RCP, Electrical, Panel, Renders, plus Plumbing, riser, Mechanical, equipment schedule, tile and countertop sheets (`app/src/lib/sheets/sheet-set.ts:47-58`, `trade-sheets.ts:34-39`). The spec's set is A1, D1, E1, P1, K1, K2 and a custom sheet, with no RCP and no mechanical sheet. E1 prints device height notes today; the spec forbids them on plans. The permit set is forced to 24x36 today; the spec defaults to 11x17.
5. **Modes become layers.** Today Electrical, Ceiling/RCP, Cabinets and Countertops are separate modes, and the plan has an Existing/Proposed switch. The spec has one layer list of ten shared by Plan, Elevation and 3D, with all phases shown together by color.
6. **Renders.** Every cloud render today is an AI image edit of a 3D guide picture (`app/src/server/jobs/handlers/render-provider.ts:1-12`), with providers, tiers, dollar costs and allowances around it, and a browser path tracer beside it. The spec is Blender Cycles on a worker and no generative AI. The held ticket EZD-1120 (real local runner) is superseded.
7. **Code checks.** Today a check is a server run started by a button, and an edit only marks it "Check not run" (`app/src/editor/check/use-code-check.ts:75-109`). The spec runs Automatic rules live, re-runs only the rules that read the moved item, and marks failures in Plan, Elevation and 3D.

## What already matches

- Wall tool: click corners, typed length along the cursor, click the first point to close, Esc to end (`app/src/editor/tools/wall-chain.ts:88-143`).
- Changing a wall's length moves joined walls (`packages/geometry/src/moves/resize-wall.ts:56-94`).
- Wall thickness 4 1/2", height per wall, phase existing/new/demo.
- Feet-and-inch entry in every form the spec lists (`packages/geometry/src/length.ts:15-68`).
- Rooms detected from walls, area always computed.
- Autosave with a debounce; issuing a sheet set freezes a version.
- 3D click selects and opens the inspector; demo hidden by default; neutral material when nothing is selected.
- Title block has every field the spec names (and more).
- PDF export is vector with real text, one page per sheet, as a set or one sheet (PDFKit, on the server).
- Renders record their model version.
- R3-052, R3-053, R3-095 and countertop receptacle spacing run as automatic rules; checks never change the model; results list exists.
- three.js and GLTFExporter are already dependencies (the exporter is used for GLB/USDZ export, not renders).

## Gaps by area

### Model data and geometry

| Spec item | Today | Needed |
| --- | --- | --- |
| Level elevation, default wall height, `defaults.mounting`, island height | Wall height 96 and base height 34 1/2 are constants; floor has name, order, height to next | New project-level defaults |
| Wall `cabinetHeights`, face zones | One finish per wall side | New fields |
| Opening `center` as an offset; cased opening | Center is an absolute point; kinds are door, window, garage door | Reshape, add kind |
| Cabinet host, offset, override, counter flag, appliance group | Ordered run lists | Reshape (reversal 2) |
| Island and peninsula runs with base height, overhang, attached wall | Island is a run with no host wall; peninsula only inferred in one code rule | New fields and kind |
| Device host, offset, discipline, source cabinet; sconce, pendant, ice maker, dedicated types | Free points; GFCI is a protection field | Reshape (reversal 3) |
| One Ceiling record per room | Ceiling type on the room, soffits and trays as separate objects | Reshape, mostly renaming |
| Room line for open plans | None | New object |
| Catalog item carries symbols per sheet, elevation symbol, mounting height, takeoff items, created items | Dimensions, install specs, texture; nothing creates a circuit or supply from a dishwasher | Large catalog extension |
| Cabinet placement zones, 8" snap, nearest free side, refusal | None (list model) | New placement engine |
| Sample kitchen fixed test | No such test | New golden test |

Migration: the schema is at version 8 with 7 steps, each changing one object at a time (`packages/geometry/src/schema/migrate.ts:157-165`). The new shapes need steps that read several objects together (opening point to wall offset, run order to cabinet offset, face line to centerline). Design options embed objects and need the same treatment.

### Input, editing and UI

| Spec item | Today | Needed |
| --- | --- | --- |
| Elevation tab: one per wall face, wall picker, previous/next, height dimensions, ceiling outline | Only the cabinet-run elevation and sheet elevations | New view |
| Placing and dragging devices, wall lights, plumbing in elevation | None | New |
| Placing a device on a wall face in 3D | 3D has Select and Measure only | New |
| Scanned image as an underlay | PDF underlay with scale calibration exists; jpg/png do not | Add image sources |
| Wall detection from an image or PDF | Detection exists for Polycam and DXF only | Open question 3 |
| Snap: 1" grid, endpoints within 6", 8° of square, modifier key off | 1/2" step, 10 px capture, 5° to 45° multiples, no hold-key bypass | Change values, add bypass |
| Delete wall deletes hosted items after a count warning | Hosted items are kept and un-hosted, no warning | Change |
| Inspector: wall cabinet heights, open elevation; cabinet custom height; device from wall start; nothing-selected panel | Not present; empty panel shows a hint | Add |
| Header tabs Plan, Elevation, 3D, Sheets, Render, Takeoff | Plan, 3D, Sheets, Render; Takeoff is a left-panel tab | Add two tabs |
| Status bar model counts; room area to one decimal | No counts; whole SF | Add |
| Shortcut L = light | L = Dimension | Change |
| Plan conventions: wall cabinets dashed, tall with an X, stacked symbols with leaders | Not found | New |
| 3D finishes toggle; line style with hidden edges removed | Finishes always on; line style exists, hidden-edge removal unverified | Add, confirm |
| Room line tool; cabinet tool on the plan; island by clicking open floor | None | New |

### Sheets and export

| Spec item | Today | Needed |
| --- | --- | --- |
| Per-sheet layer table with dark and gray pens | Discipline sheets draw the full plan in one ink | New; basis of E1, P1, K1 |
| Per-sheet symbol for one catalog item | None | New |
| Stacked-symbol offset at 10" with leaders, and the sheet note | None | New |
| K1 cabinet plan, K2 cabinet elevations, X1 custom sheet | None; cabinet schedule prints on the Elevations sheet | New |
| Legend with counts | Symbol key without counts | Add counts |
| Plan scale chosen as the largest that fits | Fixed 1/4" with a user override; largest-fit exists for countertops only | Reuse |
| 3D line drawing on a sheet as hidden-line vectors | None; no edge-projection library | New dependency and code |
| Version compare lists added, removed and moved | Changed and removed are outlined; added and moved are not | Extend |
| Performance targets | Budgets exist for pan, drag, first 3D and autosave; none for sheet regeneration, PDF export, 3D rebuild or takeoff | Add budgets |

Stored today that the spec says is never stored: the sheet set object holds viewports, annotations, revision clouds and panel cells (`packages/geometry/src/schema/sheet-set.ts:186-207`). The sheet list and linework are already generated. See question 5.

Libraries: three.js and GLTFExporter are in. jsPDF and svg2pdf.js are absent; PDFKit does the same job on the server. three-edge-projection is absent. `clipper2-wasm` is listed in `docs/architecture.md:318-319` but no import of it was found (*unverified*; needs a second look).

### Takeoff

Sample kitchen, today's rules against the spec's expected numbers (hand arithmetic, not run):

| Check | Spec | Today |
| --- | --- | --- |
| Floor area | 171.3 SF | 171.3 SF, shown only inside the paint and tile lines |
| Gross wall | 360.0 SF | 360.0 SF, only in rooms with new work |
| Openings | 28.3 SF | No line |
| Net drywall and paint | 331.7 SF | Paint 360.0 SF (openings under 20 SF are not deducted); drywall about 744 SF (new walls only, both faces, no deduction) |
| Base trim | 25.3 LF | 49.9 LF (doors deducted, cabinets and demo not) |
| Flooring less cabinets | 123.4 SF | About 144.3 SF, and only with a tile layout |
| Countertop length | 15.5 LF | No length line; area per piece exists |

Missing lines: openings, demo quantities, backsplash, counter length, plain flooring, sloped ceiling area, studs, plates, headers, electrical boxes, plank flooring. Waste is blank until entered today; the spec gives 12%, 10% and 15% defaults. Takeoff counts New objects only today; the spec counts every non-demo wall face. Takeoff recomputes only while its panel is open. Wire is already computed today although the spec leaves it open. A computed snapshot is stored with each sent version.

### Code checks

| Spec item | Today | Needed |
| --- | --- | --- |
| Live on edit, incremental | Manual server run, whole catalog | Reversal 7 |
| Markers in Plan, Elevation and 3D | Go-to selects and zooms on Plan only | New |
| R3-055 ceiling over fixtures | Tests the whole footprint | Tighten to the fixture area |
| Over-counter rule and the check that flags a receptacle left outside it | None; nearest is NE2-104 | New rule from the catalog text |
| Editable mounting defaults at placement | 16" and 48" exist only as wire-length fallbacks | New |
| Countertop GFCI; Needs-data prompt in the inspector | *Unverified* | Confirm |

### Selections and rendering

| Spec item | Today | Needed |
| --- | --- | --- |
| Blender runner, scene script, pinned version | Worker protocol and a stub runner only | New |
| Job bundle: glTF, materials file, lights, camera, size | Job carries a guide image | New |
| One automatic retry | One attempt, manual retry button | Change |
| Jobs wait when no worker is online | Message exists, but the job falls back to the cloud AI path | Remove fallback |
| Out of date by version, automatically | A sweep on approved renders, decided by a person | Simplify |
| Preview and Final quality | Fast, standard, photoreal tiers tied to AI models | Replace |
| Camera presets | Saved view, current view, site photo | Add presets, drop photo |
| Slots for cabinet doors, boxes and end panels, hardware, trim, soffit and tray faces, backsplash | Wall sides, floor, ceiling, cabinet item, counter, fixture | Add slots |
| Wall zones: bands and areas that follow the model | One tile layout from the floor to a height | New zone object and takeoff |
| Typed selections: color with hex and sheen, product image at real size, tile or plank with grout, slab with vein | A catalog item with a texture and a finish text | New types |
| 3D and render read the same materials | 3D maps the texture; the render gets a picture | Shared materials file |
| Client approval per surface | Offer-based approval exists | Tie to slots |

Reusable as is: the job queue, the core of the render table, the worker key/heartbeat/claim protocol, the renders list and viewer, comments, the client gallery, and the company catalog.

## Built today but not in the spec

The spec says it "describes the target system on its own terms", so silence may not mean removal. These need a yes or no (question 2):

- Sheets: Cover, Existing plan, Details, Panel schedule and load calc, plumbing riser, tile, countertop and Renders sheets; hand-placed annotations and revision clouds.
- Polycam and architect DXF import review (the spec says Polycam comes later; it is built).
- Tools: Room rectangle, Move, Text, Sketch, Revision cloud, Measure, Garage door, Fixtures; 3D x-ray style and scan mesh layer.
- Model detail: wall layers, bearing flag, rough openings, impact ratings, cabinet face layouts and trim, countertop pieces with edges and cutouts.
- The mechanical layout itself (ducts, equipment), as distinct from the mechanical sheet.
- The Ceiling editor (54 files). The ceiling model stays because it drives elevations and 3D; only the RCP view and sheet are named for removal.
- AI finish suggestions and the AI assistant (not client renders).
- Wire takeoff; the stored takeoff snapshot per sent version.

## Size of what comes out

- RCP: `app/src/lazy/rcp-sheet/`, `app/src/lib/sheets/rcp-*.ts`, the fixture schedule table, the RCP scope box, three sheet tests and about seven e2e specs.
- Mechanical sheet: `app/src/lazy/mechanical-sheet/`, the M parts of the trade sheets and tables, one PDF test and three e2e specs. The mechanical code-check rule sets are not touched by the spec.
- AI renders: about 30 files in `app/src/server/renders`, 10 or more routes, the Render models settings screen, the provider registry, and the tables for tiers, allowances and credits (tickets EZD-1102, 1103, 1105, 1107, 1108, 1113, 1117, 1121, 2038 built these).

## Decisions after the audit

| Date | Question | Josh's answer | Effect |
| --- | --- | --- | --- |
| 2026-12-19 | 1. Typed wall lengths | Keep inside-face | The wall's stored line stays the inside finished face; no re-basing of walls, offsets or saved projects. The spec's centerline fields (Wall a, b) and its inside-area formula are read as inside-face geometry. Behavior test 10 becomes: typed 10', 8', 10', 8' closes a room 120" x 96" inside, 80.0 SF. The sample kitchen is entered as 145 1/2" x 169 1/2" inside and its eight expected numbers are unchanged. Reversal 1 is dropped, and group 2 loses the face-line-to-centerline migration. |
| 2026-12-19 | 8. Existing projects | Only test data | No saved project has to survive the model change. The new model shapes (cabinet host and offset, hosted devices, opening offset) need no cross-object migration of old projects; test projects are reseeded from fixtures. The schema still gets a new version number and the stored samples of earlier versions still load, as architecture rule 5 requires. Group 2 drops from about 14 tickets to about 10. |
| 2026-12-19 | Devices (reversal 3) | Some devices are floor mounted, so not everything is locked to a wall | A device's host is a wall, the floor or the ceiling, as the spec's Device table allows. Only wall-hosted devices get an offset and a height on the wall; floor and ceiling devices keep a free plan position. Floor receptacles and similar are floor-hosted types in the catalog. |
| 2026-12-19 | Code checks (reversal 7) | Keep checks running only when clicked; too much running in the background would slow the system | Overrides the spec's "Run live from model positions and heights" and "Moving an item re-runs only the rules that read it". Checks stay a run the user starts, and an edit still marks the result "Check not run". Reversal 7 is dropped. Group 11 keeps only: markers in Plan, Elevation and 3D after a run, the over-counter receptacle check, and R3-055 at the fixture area; about 4 tickets instead of 9. The "takeoff and code check update under 100 ms" target applies to takeoff only. |
| 2026-12-19 | 2. Built but not in the spec | Keep all of them. "We need a clear way to set the original layout, which will be A-1 of the plan set. Then any changes can be made" | Nothing outside the RCP sheet and view, the mechanical sheet and AI client renders is removed. New requirement: the original (existing) layout is set first, in a clear step, and prints as sheet A-1; changes are then made on top of it. This changes the spec's sheet table, where A1 is the floor plan with new walls hatched: the existing layout takes A-1 and the other sheets follow. How the user marks the original layout as set, and the numbering of the rest of the set, need a design. |
| 2026-12-19 | 3. AI render code | Leave it switched off; "we may end up needing" it | The AI render path, providers, tiers and render dollars stay in the code, turned off for client renders. Group 14 becomes a switch and its tests, about 2 tickets instead of 6. EZD-1120 is still superseded by the Blender runner. |
| 2026-12-19 | 4. Permit paper | Agree: 11x17 default, 24x36 option | Lift the forced 24x36 on permit sets. |
| 2026-12-19 | 5. Sheet notes and revision clouds | Keep | They stay saved model objects. "Never stored" covers linework, legends and schedules only. |
| 2026-12-19 | 6. Working copy saved per object | Yes | No storage change. |
| 2026-12-19 | 7. Takeoff counts every non-demo wall | Yes | Follow the spec; "new work only" stays as a view option. |
| 2026-12-19 | Spec Q1. Paper sizes | Also standard printer paper | Three sizes: 8 1/2 x 11 (letter), 11x17 (default), 24x36. Plan scale must drop below 1/4" = 1'-0" where a plan does not fit on letter; the scale rule needs a worked example. |
| 2026-12-19 | Spec Q2. Wire takeoff | Keep it; "this will have to be refined because only 1 run per circuit goes to the panel" | Wire stays in the takeoff. Rule to refine: one homerun per circuit to the panel, with device-to-device runs within the circuit, not a panel run per device. Compare with today's rule in `packages/geometry/src/takeoff/counts.ts:603-700` before writing the ticket. |
| 2026-12-19 | Spec Q3. Layout import | Automatic detection in v1; hand drawings are not to scale, so AI has to read the drawing and compute an accurate layout | Group 15 grows: an AI read of the sketch (walls, openings and the written dimensions), a layout solved from the written dimensions, not the drawn lengths, and a review step where the user confirms or corrects before it becomes the model. Tests use stubs (CLAUDE.md rule 5). About 8 tickets instead of 4. |
| 2026-12-19 | Spec Q5. Cloud render provider and cost | OK to wait for the Mac test | Open until tested. |
| 2026-12-19 | Spec Q6. Multiple levels | Keep | Floors stay in the first release. |
| 2026-12-19 | Spec Q7. Exterior elevations | v2 | Out of the first release; add to non-goals when tickets are filed. |
| 2026-12-19 | Spec Q4. Edge-projection add-on | "Find answer please" | Checked 2026-12-19 (GitHub API and the npm registry). Use `three-edge-projection` by Garrett Johnson, the author of `three-mesh-bvh`, which the app already uses. License MIT. Maintained: v0.0.12 released 2026-12-07, v0.0.11 on 2026-10-29, not archived, 12 open issues. Three cautions. (1) It is not on npm under that name (the npm entry is an unrelated 0.0.3 that was unpublished in 2025), so it installs from the GitHub tag, pinned to a commit. (2) It needs `three-mesh-bvh` 0.10 or later; the app has 0.9.18, and the path tracer (`three-gpu-pathtracer` 0.0.27) shares that package, so the upgrade must be tested with it. (3) It adds `clipper2-js` ^0.9.0 and is still a 0.0.x version, so its API can change. three.js 0.186.1 already meets its minimum (0.185). Group 9 starts with a one-ticket trial on the sample kitchen. |
| 2026-12-19 | Spec Q9. Island and peninsula receptacles (placement) | "Islands and peninsulas should have elevations for each side" | Every side of an island or peninsula run gets its own elevation, viewed from outside the run facing that side, in the Elevation tab's picker with the wall faces and on the cabinet elevations sheet. Devices are placed on a side in its elevation the same way as on a wall, so no separate placement tool is needed; the device's host is the run and the side. A peninsula's attached end has no elevation. Default height for these receptacles is still open (Josh to check). Adds about 3 tickets to group 6 and a host type to group 2. |
| 2026-12-19 | Spec Q8. Appliance catalog | "Use your appliance list" | Items each appliance creates when placed: dishwasher: circuit, water supply, drain. Disposal: circuit. Refrigerator: circuit, ice maker water box. Range or cooktop: circuit, and gas if gas. Wall oven: circuit. Microwave: circuit. Range hood: circuit. Washer: circuit, water supply, drain. Dryer: circuit, and gas if gas. Water heater: circuit or gas, and water supply. Circuit sizes and whether each is dedicated come from the code rule catalog and the common loads seed (`vault/spec/sections/09s-common-loads-seed.md`), not from this list. |

Note on wire (spec Q2): today's rule is already one run per circuit, from the panel through the circuit's devices in order along the walls, plus rises and slack (`packages/geometry/src/takeoff/counts.ts:603-640`). So the refinement Josh asked for may already be met; the ticket is to confirm it on the sample kitchen and fix what differs.

## Questions for Josh

Recommendation first in each.

1. **Typed wall lengths: keep inside-face, or switch to centerline?** I recommend keeping inside-face. It is what a tape measures in an existing room, it is what the build does, and switching re-bases every wall, offset and saved project. Test 10 would then read 10' x 8' = 80.0 SF inside. The sample kitchen's numbers stay the same either way if it is entered as 145 1/2" x 169 1/2" inside.
2. **Things built but not in the spec (list above): keep them all?** I recommend yes, removing only what the spec names: the RCP sheet and view, the mechanical sheet, and AI client renders.
3. **AI render code: remove it, or leave it switched off?** I recommend removing providers, tiers and render dollars once the Blender path renders the sample kitchen. Keep the browser path tracer as the free Preview until then.
4. **Permit sets: 11x17 by default?** Today they are forced to 24x36. I recommend 11x17 default with 24x36 as the option, as the spec says, unless a building department you submit to requires 24x36.
5. **Stored sheet annotations and revision clouds: keep them as saved model objects?** I recommend yes. "Never stored" then applies to linework, legends and schedules, which are already generated.
6. **Working copy stays as one row per object?** I recommend yes. Each frozen version is already one JSON document, which meets the spec's intent, and the row model is what offline saves and conflict handling are built on.
7. **Takeoff counts every non-demo wall, not only new work?** That is what the spec says and I recommend following it, with the existing New-only filter kept as a view option.
8. **Existing projects:** are there real saved projects that must survive the model change, or only test data? This decides how much migration work is needed.

The spec's own nine open questions still stand.

## Proposed ticket groups, in build order

Not filed. Counts are estimates at the loop's 90-minute ticket size.

| # | Group | What it covers | Tickets |
| --- | --- | --- | --- |
| 1 | Sample kitchen fixture and golden tests | The fixed model and the eight expected numbers, written first so later work is measured against them | 3 |
| 2 | Model schema v9 | Project defaults, wall cabinet heights, opening offset and cased kind, cabinet host/offset/override, runs, hosted devices and new types, ceiling record, room line, with cross-object migration | 14 |
| 3 | Geometry rules | Inside normal and length, elevation orientation, cabinet height rules, placement zones and snapping, mounting defaults, over-counter rule | 10 |
| 4 | Catalog extension | Symbols per sheet, elevation symbol, mounting height, electrical and plumbing data, takeoff items, created items (dishwasher) | 8 |
| 5 | Layers in place of modes | Ten-layer list in Plan and 3D, phase colors, plan drawing conventions | 9 |
| 6 | Elevation view and editing | Tab, wall picker, dimensions, ceiling outline, device and cabinet placement and drag | 12 |
| 7 | Plan and 3D input | Cabinet tool on plan, island runs, room line, snap values, wall-delete cascade, inspector fields, status bar, 3D face placement, finishes toggle | 14 |
| 8 | Sheets | Layer table with gray and dark pens, per-sheet symbols, stacked offsets and leaders, new set A1 to X1, legend counts, auto scale, paper default, remove RCP and mechanical sheets, no height notes on plans | 16 |
| 9 | Vector 3D on sheets | Library check (open question 4), edge projection, PDF output | 4 |
| 10 | Takeoff | Rule changes, new finish lines, building materials, default waste, live update, demo lines | 12 |
| 11 | Live code checks | In-browser run of Automatic rules, dependency tracking, markers in three views, the over-counter check, R3-055 fixture area | 9 |
| 12 | Selections | Surface slots, wall zones, typed selections, real-size images, tile and plank patterns, zone takeoff, client approval per surface | 16 |
| 13 | Blender render worker | Job bundle, Blender script, Mac runner, pinned version, retry, statuses, Preview and Final, out-of-date by version, camera presets | 12 |
| 14 | Remove AI client renders | Providers, tiers, render dollars, Render models settings, cloud fallback; retire EZD-1120 | 6 |
| 15 | Image underlay and wall detection | jpg/png underlay; detection after open question 3 | 4 |
| 16 | Performance budgets | The six targets as measured budgets | 3 |

About 150 tickets. Groups 2 and 3 hold everything else up; groups 12 to 14 can run beside 5 to 11 once group 2 lands.

Before any of this is filed, the spec needs the usual readiness pass (every screen's wording and states, worked examples for each new calculation) and mockups for the Elevation tab, the layer panel and the selections screens, since "must match the approved UI" has no board to match for those yet.
