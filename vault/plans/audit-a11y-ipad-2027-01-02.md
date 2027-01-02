# Accessibility and iPad / touch audit, 2027-01-02 (rerun)

Rerun of `vault/plans/audit-a11y-ipad-2026-12-17.md` with the same method. Read from the code only (CSS, components)
on `develop` at `e5aca5ba8`. Nothing was run: no gate, no browser, no device. Sizes are worked out from the CSS (fixed
heights, or padding plus the text's line at about 1.2 times its size); contrast figures are worked out from the token
values in `styles/tokens.css` with the same formula as `styles/contrast.ts`. Paths are under `app/src/`. Anything
marked **iPad** needs a real iPad before it is fixed or closed.

Looked hardest at code merged since 2026-12-17 (982 commits): the fix tickets EZD-2163 to EZD-2227 and the 2.5D model
tickets EZD-3001 to EZD-3157: the Elevation view and its tools (3043 to 3056), the zone editor (3132), check markers
(3116, 3117), the render cameras panel (3147), the Plan cabinet picker (3057), 3D place on a face (3071), the layout
review and wall heights step (3152, 3153), surface approval on the client page (3135b), header tabs (3068), the
takeoff tab (3113, 3134), plan scale override (3089), the legend, custom sheet and sheet previews (3082, 3087, 3088b).

How the size findings were found: the 2026-12-17 scans were run again (style files with no `(any-pointer: coarse)`
rule; controls with no touch rule), and three were added: controls that lean on the shared tap-area class
(`styles/touch.module.css` `.hitArea`) by tag, style tokens used but never defined, and colour-on-background pairs in
one rule. 112 of 212 style files have a touch rule now (95 of 200 on 2026-12-17). The helper scripts are in the
session scratchpad, not the repository.

**Result: all 12 findings of 2026-12-17 (N1 to N12) are fixed, and so are the open parts of A17 and A20 that were
decided. Still open: A9 (rest) with no decision recorded, A19 by decision (Q-0930). None regressed. 13 new findings
(P1 to P13): 0 high, 1 medium, 12 low.** 10 are plain fixes; 3 need a decision (P5, P6, P10).

There is one theme. No dark theme exists in the code (`styles/tokens.css` has one set of values; no
`prefers-color-scheme` or theme switch anywhere), so "both themes" is the light theme only.

## What passed (checked again)

- Pinch zoom is not blocked; typed text is 16 px on touch (`styles/globals.css:9-15`).
- Every `:hover` style is inside `(hover: hover)` (`styles/ezd-2136-hover-css.test.ts`). No new hover or double-click
  handler in the components merged since 2026-12-17.
- No rule uses `(pointer: coarse)` any more.
- New touch check: `styles/touch-targets.test.ts` (EZD-2172) holds every button, link and box that names a CSS module
  class. Its gaps are P2, P3 and P13.
- Reading text: no `color:` rule uses a pale token outside a disabled state (28 rules, all disabled). White on amber
  or red backgrounds is gone (`styles/ezd-2170-contrast-css.test.ts`).
- Reduced motion: the app has two animations, both with a reduced-motion rule
  (`components/phone/OfflineStatusIcon.module.css:77`, `components/client/RenderGallery.module.css:21`). One smooth
  scroll is not covered (P12).
- Safe areas: no new phone screen; the new fixed panel is P8.
- New screens with their own touch rules at 44 px: Elevation's wall list, layer rows, Previous and Next
  (`lazy/elevation-view/ElevationView.module.css:30-32,117-123`), the zoom buttons (`editor/plan/ZoomStack.tsx:17`),
  the render cameras panel and quality cards (`lazy/render-setup/RenderSetup.module.css:1143`), the layout review
  (`editor/import-review/LayoutReview.module.css:158`), wall heights (`editor/plan/WallHeightsStep.module.css:108`),
  the Material section (`editor/inspector/MaterialSection.module.css:96,145`), the header table
  (`components/settings/defaults/HeaderTable.module.css:73`), the takeoff scope buttons and zone rows
  (`lazy/takeoff-screen/TakeoffScreen.module.css:294`), the viewport scale list
  (`lazy/sheets-screen/SheetsScreen.module.css:531`), the client's Approve buttons
  (`components/client/SurfaceApprovals.module.css` `.approve`, `.retry`).
- Elevation by keyboard (EZD-3056): Tab reaches the wall list, layers, Previous, Next, zoom and the drawing; the
  placing cursor moves by arrows and Enter places; arrows move a selected device; Delete, Undo and Redo work; every
  key handler skips text fields (`lazy/elevation-view/ElevationView.tsx:915-921,1165-1173,1232-1251,1688-1702`).
  The zone card has buttons for choose, up, down and delete (`lazy/elevation-view/elevation-zones.tsx:275-326`).
- Elevation by touch: tap selects, drag moves, pinch zooms, one finger on empty wall pans
  (`ElevationView.tsx:1609-1660`); the drawing has `touch-action: none` (`ElevationView.module.css:60`).
- Plan check markers have a name for a screen reader (`editor/plan/CheckMarkers.tsx:121-122`) and take no pointer.
- The six header tabs keep 44 px on touch under 1024 px wide (`components/shell/EditorHeader.module.css:117-146`).
  **iPad:** that they fit on one line at 768 px wide is not checkable from code.
- The legend, custom sheet X-1 and letter previews add drawn sheet content only, no new control.

## 1. The 2026-12-17 findings

| Id | Now | Ticket | Checked at |
| --- | --- | --- | --- |
| N1 | fixed. Not re-checked on a device (**iPad / iPhone**) | EZD-2168 | Insets now in `components/phone/PhoneFrame.module.css`, `field-pack/FieldPack.module.css`, `field-pack/PlanPanel.module.css`, `field-pack/plan/PlanViews.module.css`, `field-measure/FieldMeasure.module.css`, `components/client/ClientPage.module.css`, `ClientPlans.module.css`, `CompareSheet.module.css`, `components/auth/auth.module.css`, `components/shell/EditorFrame.module.css:11-12` (all four sides), `components/states/Toast.module.css:6` |
| N2 | fixed | EZD-2170 | `components/projects/Projects.module.css:247`, `editor/lock-ui/LockUi.module.css:66` (`--ez-amber-strong`) |
| N3 | fixed | EZD-2171 | `components/projects/ProjectCard.tsx:112` |
| N4 | fixed | EZD-2169 | `lazy/countertops/CountertopsView.tsx:308` |
| N5 | fixed | EZD-2173 | `lazy/cabinet-run/CabinetLibrary.tsx:319` (tap, Enter) |
| N6 | fixed | EZD-2171 | `lazy/sheets-screen/SheetRail.tsx:125-143` (shared menu helper) |
| N7 | fixed | EZD-2171 | `field-pack/TaskPhotos.tsx:10` and below |
| N8 | fixed | EZD-2172 | The check's own test names every N8 file (`styles/touch-targets.test.ts`, last case) |
| N9 | fixed | EZD-2171 | No `(pointer: coarse)` rule left in any stylesheet |
| N10 | fixed | EZD-2170 | No `color` white on `--ez-red` or `--ez-amber`; held by `styles/ezd-2170-contrast-css.test.ts` |
| N11 | fixed | EZD-2172 | `styles/ezd-2172-pale-fill-css.test.ts`, `styles/css-colour-rules.ts:94` |
| N12 | fixed, with gaps (P2, P3, P13) | EZD-2172 | `styles/touch-targets.ts`, `styles/touch-targets.test.ts` |
| A17 (rest) | fixed | EZD-2173 | `editor/field-tasks/FieldTasks.tsx:394-402` (↑ ↓ buttons) |
| A20 (rest) | fixed for the phone, client and sign-in boxes, as decided; office boxes left as the mockups draw them | EZD-2170 | `--ez-input-outline` (3.35:1) at `components/auth/auth.module.css:69`, `components/client/ClientComments.module.css:153`, `components/client/SignatureCard.module.css:48`, `field-measure/FieldMeasure.module.css:105,284`, `field-pack/MeasurePanel.module.css:153`, `field-pack/PhotoPanel.module.css:92` |
| A9 (rest) | open, no decision recorded | none | `components/client/ClientComments.tsx:320-331` still places a pinned comment by pointer only |
| A19 | open by decision | Q-0930 | unchanged |

## 2. New findings in code merged since 2026-12-17

| Id | Severity | Where | Who is affected | What happens |
| --- | --- | --- | --- | --- |
| P1 | medium | `lazy/elevation-view/ElevationView.module.css:300,324` (also `:226,330`), `lazy/scene-3d/Place3d.module.css:23,37`; older: `components/catalog-drawer/CatalogDrawer.module.css:409` | Everyone | The token `--ez-ink-2` is used six times and defined nowhere (`styles/tokens.css` has no such name). For `stroke` an undefined token means no line at all, so in Elevation the zone band lines that are not the chosen one (`.zoneLine`) and the outlines of backsplash and shower-tile areas (`.zoneArea`) are not drawn; only their labels show, and the drag handle has no visible line. The four text uses fall back to the ink colour and read fine. `--ez-slate-100` (the catalog's Discontinued tag background) is also undefined; its text still reads. Read from the CSS rules; **confirm with one look in a browser** (no iPad needed). |
| P2 | low | `lazy/elevation-view/ElevationView.tsx:967,1008,1086` with `ElevationView.module.css:229-232`; `lazy/elevation-view/elevation-zones.tsx:260` with `ElevationView.module.css:356-360`; `lazy/scene-3d/Place3d.tsx:311` with `Place3d.module.css:26-29` | Touch: iPad | Four lists (the Electrical, Plumbing and Cabinet tool cards in Elevation, the kind list of 3D place) and the zone height box are 32 px tall and get their touch size only from the tap-area class, which draws an unseen `::after` box. Browsers do not draw `::after` on a list (`select`) or a text box, so on an iPad these stay 32 px. The touch check counts the class as held on any tag (`styles/touch-targets.ts:256`). **iPad:** confirm the tap height. |
| P3 | low | `editor/tools/parts/pieces/cabinet-picker.tsx:69,80` with `cabinet-picker.module.css:41-55`; `lazy/elevation-view/elevation-zones.tsx:275-326` with `ElevationView.module.css:340-366` | Touch: iPad | The Plan cabinet picker's rows are about 28 px tall with no gap, and the zone card's buttons are 32 px with 4 to 6 px gaps; each carries the 44 px tap-area class, so neighbouring tap areas overlap by 8 to 16 px and the later row wins: a tap on the lower edge of one cabinet row picks the row under it. |
| P4 | low | `lazy/elevation-view/elevation-drag.ts:43` (`PICK_IN = 6`), `ElevationView.module.css:311-315` (`stroke-width: 14`), `ElevationView.tsx:486`, `elevation-zones.tsx:26` | Touch: iPad | A device is picked within 6 drawing inches of its centre and a zone line is dragged by a 14 px strip, whatever the pointer. At the fitted size a 12 ft wall gives about a 50 px target, a 20 ft wall about 30 px; the zone strip is 14 px always. Check marker counts (3.6 in) and zone labels (4 in) shrink the same way, to about 9 to 10 px on a 20 ft wall. Pinch zoom and the zone card's buttons are the way round. **iPad:** try a long wall. |
| P5 | low | `lazy/elevation-view/ElevationView.tsx:1609-1633` (select is a press only), `:1232-1251`; `elevation-zones.tsx:189,208` | Keyboard | In Elevation no key selects a device, fixture or cabinet, and a zone is picked (to set its material) by a click only. The arrows move a device only after a pointer selected it, or it came selected from the Plan. So "every action has a keyboard path" (EZD-3056) holds for placing and zones' lines, not for choosing an existing item. |
| P6 | low | `lazy/elevation-view/ElevationView.tsx:1751-1753`, `:467` | Screen reader | The Elevation drawing is marked as an image (`role="img"`) but takes focus and keys; a screen reader announces a picture and nothing says what is on the face, what the keys do, or that a check marker is there (the Elevation's markers are hidden from it; the Plan's are named). |
| P7 | low | `lazy/elevation-view/ElevationView.tsx:1593-1596,1742` | Touch: iPad | While a placing tool is on, a tap places through the `click` event and a pinch is allowed; nothing skips a click that follows a pinch. Safari should not send one after two fingers, but if the first finger stays still it may. **iPad:** pinch with the Electrical tool on and see that nothing is placed. |
| P8 | low | `editor/plan/WallHeightsStep.tsx:69-75`, `WallHeightsStep.module.css:4-12` | Keyboard, screen reader, iPad | The Wall heights step is a new hand-made `role="dialog"`: focus does not move to it when it appears, Escape does nothing, and it is not on the shared dialog (`a11y/InlineDialog.tsx`). It is a fixed panel sized with `100vh` and no safe-area inset, so on an iPad its foot (Done) can sit under the home bar or the browser bar. **iPad:** check the Done button with eight or more walls. |
| P9 | low | `components/client/SurfaceApprovals.tsx:146-160` | Keyboard, VoiceOver (client, phone) | After Approve the button is replaced by the "Approved" text, so the focused button is gone: focus drops to the page top and nothing is announced. |
| P10 | low | `components/settings/code-edition/CodeRules.module.css:87,173`, `components/settings/defaults/DefaultsForm.module.css:168`, `ShortcutsTable.module.css:53`, `components/settings/libraries/Libraries.module.css:243`, `components/settings/users/Roles.module.css:234`, `editor/electrical/DeviceToolbar.module.css:48`, `editor/import-review/ImportReview.module.css:373`, `editor/inspector/InspectorPanel.module.css:303`, `lazy/phone-3d/PhoneViewer3d.module.css:107`, `lazy/render-setup/RenderSetup.module.css:640`; outlines: `editor/import-review/LayoutReview.module.css:49,65`, `editor/plan/WallHeightsStep.module.css:65,78` | Contrast | Selected chips and tools show `--ez-cobalt` text on `--ez-cobalt-tint`: 4.42:1, just under 4.5:1 (11 rules; the Plan device toolbar is the new one). The two new screens outline their boxes and buttons in `--ez-slate-300` (2.55:1 against the 3:1 mark). The contrast checks read `color:` alone and white on red or amber, not colour on a tint. |
| P11 | low | `editor/electrical/DeviceToolbar.tsx:141-150` | Touch, screen reader | The Circuit tool is disabled until a circuit is picked and says why only in a `title` (hover). A finger or a screen reader gets a dead button. |
| P12 | low | Older, missed before: `editor/field-conflicts/FieldConflictsPanel.tsx:218-225`; `components/client/ClientComments.tsx:360` | Screen reader; reduced motion | The full-screen conflict photo is a button holding only a picture with empty `alt`, so it has no name (the measurements one has, `FieldMeasurementsInspector.tsx:274`). The client comment list scrolls smoothly with no reduced-motion test. |
| P13 | low | `styles/touch-targets.ts:207-211,256`; `styles/tokens.test.ts:186-201`; `styles/ezd-2170-contrast-css.test.ts` | Process | The touch check takes the tap-area class on any tag (P2), does not see overlap (P3), and takes any padding inside a touch rule as a size. The tokens test checks that `--ez-text-*` names exist, not the other tokens (P1). No check reads `stroke:` or a colour on its own background (P10). |

### Fixes

**P1.** Replace `--ez-ink-2` with `--ez-slate-700` (10.13:1 on white) in the six places and `--ez-slate-100` with
`--ez-divider`; widen the tokens test (`styles/tokens.test.ts:186`) from `--ez-text-*` to every `var(--ez-*)`.

**P2.** Under `(any-pointer: coarse)` give `.toolSelect`, `.zonesInput` and Place3d's `.select`
`min-height: var(--ez-touch-target)`; drop the tap-area class from them.

**P3.** Under `(any-pointer: coarse)` give the cabinet picker's `.row` and the zone card's `.zonesButton`
`min-height: var(--ez-touch-target)` and drop the tap-area class there.

**P4.** For a touch pointer pick within the larger of 6 in and 22 px at the current zoom (`svgScale()` is already at
hand), and widen `.zoneLineHit` to the touch target under `(any-pointer: coarse)`. Text sizes: leave, zoom covers it.

**P5.** Needs a decision, see below.

**P6.** Needs a decision on the words; the structure is plain: `role="application"` (or `group`) with the existing
label, `aria-describedby` a hidden line, and a visually hidden list of the face's items and check markers.

**P7.** Note the time a pinch ends and skip a click that comes within the same gesture.

**P8.** Build it on `InlineDialog` as a non-modal panel (focus to the title on open, Escape as Done), or make it a
labelled region and move focus to its title when it appears; size it with `100dvh` less the safe-area insets.

**P9.** Give the Approved text `role="status"` and move focus to the next Approve button (or the card title when
none is left).

**P10.** `--ez-cobalt-text` on the tint (6.84:1) in the 11 rules; `--ez-input-outline` (3.35:1) on the two new
screens' boxes; add a colour-on-background case to `styles/ezd-2170-contrast-css.test.ts`.

**P11.** Keep the button focusable with `aria-disabled` and point `aria-describedby` at a line with the same
existing text (`office.electrical.tool.circuit_pick`), shown under the toolbar while no circuit is picked.

**P12.** `aria-label` with the existing close or photo text on the conflict photo button; use `behavior: 'auto'`
when `prefers-reduced-motion` matches.

**P13.** In `heldBy`, count the tap-area class only on `button`, `a` and check or radio inputs; add the two checks
named in P1 and P10.

## 3. Plain fix or needs a decision

**PLAIN FIX:** P1 (medium), P2, P3, P4, P7, P8, P9, P11, P12, P13 (all low).

**NEEDS A DECISION**

| Id | Severity | Question | Recommendation |
| --- | --- | --- | --- |
| P5 | low | How a keyboard user chooses an existing item or zone in Elevation | With the drawing focused and no placing tool on, Tab and Shift+Tab stay as they are and two keys step the selection through the face's items left to right (for example the bracket keys, which the default key map in `lib/defaults/shortcut-keys.ts` does not use); Enter on a chosen zone line's row in the card opens its material. No new visible control |
| P6 | low | What a screen reader is told about an Elevation face | One hidden line of instructions and a hidden list "item, height, distance from wall start", plus the Plan's marker text for each check marker; wording to be written |
| P10 | low | Selected chips are cobalt on the cobalt tint (4.42:1) | Darker cobalt text (`--ez-cobalt-text`), no other change |
| A9 (rest) | low | A client cannot place a pinned comment from the keyboard | Leave for v1, as recommended on 2026-12-17; record it so the row closes |

## 4. Contrast (the question left open by Q-0906, "assessed later")

The request named ticket EZD-906 for contrast. EZD-906 is "Convert layers" (merged 2026-12-06) and has nothing to do
with contrast; the open contrast item is decision Q-0906 (2026-11-27, "B. This will be assessed later"), overridden
in part by Q-0924 and closed further by EZD-2139, EZD-2140 and EZD-2170. Assessment from the token values:

- **Done and held by tests:** reading text (no pale grey, red or amber text outside disabled states); white text on
  red and amber; text boxes on the phone, client and sign-in screens (3.35:1). Body greys: slate-500 is 5.1 to 5.6:1
  on every surface tint, slate-700 10.1:1, cobalt 4.98:1 on white and 4.65:1 on the canvas grey, status text on its
  tint 5.5 to 7.6:1.
- **Still under the mark (no separate contrast ticket is needed; these three items are all that remains):**
  1. P10: cobalt on cobalt tint, 4.42:1, 11 rules. Plain token swap.
  2. Office text boxes outlined in `--ez-border` (1.30:1): 63 rules, most in Settings (17), then Reference,
     Electrical, Countertops, the inspector. Left on purpose on 2026-12-17 ("leave the office editor as the mockups
     draw it"); plus the two new `--ez-slate-300` outlines in P10. Changing these is a look change on every office
     form, so it stays a decision, not a fix.
  3. P1: the undefined token, which is a missing line, not a pale one.
- **Not assessable from the tokens:** colours set in drawing code (the Plan's existing, new and demo pens, sheet
  pens, 3D), and any text over a photo or render.

## iPad landscape and upright, checked from the CSS

- Editor frame: insets on all four sides now (`components/shell/EditorFrame.module.css:11-12`).
- Elevation: the screen fills the canvas region (`ElevationView.module.css:2-11`); the tool card sits bottom left
  (`:207-221`), the zoom buttons top right; the wall and layer lists scroll as one panel (`:78-85`).
- Header: six tabs, compact under 1024 px (`EditorHeader.module.css:117-146`).
- **iPad, not checkable from code:** N1's insets on a real notch and home bar; six tabs at 768 px; whether the
  Elevation tool card covers the floor line of a short wall; P2, P4, P7, P8. The Render view, Render setup, 3D
  panels, Reference, Supplier markup and Takeoff still have had no live iPad look since they were built, and the
  Elevation view has had none at all.
