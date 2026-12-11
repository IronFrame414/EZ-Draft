# Accessibility and iPad / touch audit, 2026-12-11 (rerun)

Rerun of `vault/plans/audit-a11y-ipad-2026-11-27.md` now that every buildable ticket is done. Read from the code only
(CSS, components, service worker rules) on `develop` at `4124fa770`. Nothing was run: no gate, no browser, no device.
Sizes are worked out from the CSS (fixed heights, or padding plus the text's line at about 1.2 times its size), so each
one should be checked on a real iPad or phone before it is fixed. Paths are under `app/src/`.

Looked hardest at code merged since 2026-11-27 (1,149 commits, 70 new style files): the field pack's Plan, 3D, Measure
and Photo tabs, the client page, Render, 3D panels, Reference, Supplier markup, Takeoff, the catalog drawer, the office
Field tasks / Field measurements / Field conflicts screens and the new Settings pages.

How the size findings were found: a script listed every button, link, input and select whose own style file has no
`@media (any-pointer: coarse)` rule and which does not carry the shared touch class (`styles/touch.module.css`), then
the rules were read. 67 of the 196 style files have a touch rule; the gate's own iPad check (EZD-1708,
`app/e2e/accessibility.spec.ts`) covers the editor rail, header, edit bar and the Settings nav pages only, so the
screens below are not held by any test.

**22 findings** (A1 to A22): 0 high, 11 medium, 11 low. 15 are plain fixes (two of them, A9 and A17, have an optional part for Josh); 7 need Josh (a look, a layout, a scope call or wording): A4, A5, A6, A7, A19, A20, A21.

"Look" column: **Josh** = it changes how something looks or reads, so Josh decides. **Code** = no visible change on
desktop, an agent can fix it.

## What passed

- Pinch zoom is not blocked anywhere (`app/layout.tsx:16` sets only the theme colour; no `user-scalable` or
  `maximum-scale`). `touch-action: none` is only on drawing canvases that do their own pinch.
- Typed text is 16 px on touch (`styles/globals.css:9-15`), so iPhone Safari no longer zooms on focus.
- No hover-only reveal: the two `opacity: 0` reveals and the rail tooltips are inside `(hover: hover)`
  (one small exception, A6).
- Field pack controls are 44 px or more from the CSS: room chips, tabs (56 px), Layers, zoom, sheet close buttons,
  task tick (44 px area round a 22 px box), task buttons, Measured field, Save PDF, Retry, Photo tab buttons,
  elevation rows, Layers switches (shared touch class), stale-action buttons. Phone 3D viewer buttons carry the touch
  class. Sign-in, sign-up and invite pages are 44 px with 16 px text (`components/auth/auth.module.css:67,90,139`).
- Offline: the field pack's tabs and sheets load on first tap, and the worker stores those parts with the page
  (`lib/pwa/sw-rules.mjs:204-240`), so they open with no signal; a part that cannot load shows a line with Retry
  (`field-pack/LazyPart.tsx:37-41`). Field pages fall back to the stored copy after a short wait or a server error.
- Names: the unnamed-control scan of all components found no icon-only button without a name and no image that needs alt text without it; the gate's axe run (button and link names) covers every editor tab, Settings page and phone screen.
  Field pack tabs have arrow keys and the open-task count in the tab's name. Photo pins and detail bubbles on the
  plan are keyboard buttons with names.
- Client page: Approve/sign fields, option rows (48 px), gallery dots and the before/after handle are 44 px.
- Toasts and the reload notice are lifted above the field tab bar (`components/states/Toast.module.css:6`).

## The 2026-11-27 findings

| Old id | Now | Note |
| --- | --- | --- |
| A1, A2 | fixed | EZD-2002: short wait then stored copy, also on 5xx (`lib/pwa/sw-rules.mjs:11-14`); the newer phone copy of rooms wins (`field-measure/FieldMeasureScreen.tsx:21-23,140`). |
| A3 to A6 | fixed | EZD-2025 (Q-0903 A): not-saved line with Retry, reasons shown. |
| A7 | fixed for landscape, open upright | EZD-2026 (Q-0904 A) side-by-side from 1024 px wide in landscape (`field-measure/FieldMeasure.module.css:514`). An iPad held upright still stacks; see A5. |
| A8, A27 | fixed | EZD-2027 (Q-0905 A), `styles/globals.css:9-15`. |
| A9 | fixed | The ⋯ menu uses `a11y/use-menu-dismiss.ts` (outside press, Escape, focus return). |
| A10 | open by decision | Q-0906 B. Still `--ez-slate-400` (`FieldMeasure.module.css:354,358`). See A20. |
| A11 to A14 | fixed | EZD-2004: wall lengths spoken, keypad keys named, tab count in the name and arrow keys, page language set on field pages (`a11y/HtmlLang.tsx`). |
| A15 | changed | EZD-2028 lifted toasts above the tab bar. The safe-area part does nothing yet; see A1. |
| A17 | changed | Q-0908 B: the editor now runs upright from 744 px (EZD-2031). The phone notice still has no links; see A7. |
| A18 | fixed | EZD-2029 (Q-0909 A): the left panel folds away on touch. |
| A19 | fixed | The elevation uses the shared finger-hold (`lazy/cabinet-run/CabinetRunView.tsx:116`). |
| A20 | fixed | A tap or Enter on a library row adds it (`lazy/cabinet-run/CabinetLibrary.tsx:249-250`). |
| A21 | fixed | F2 or Enter starts a circuit rename (`editor/electrical/ElectricalPanel.tsx:411-413`). |
| A22 to A26 | fixed | EZD-2003, with its own gate test (`app/e2e/ezd-2003-ipad-touch-targets.spec.ts`). The same gap is back in screens built since; see A9 to A15. |
| A28 | fixed for the nine named dialogs | They use `a11y/InlineDialog.tsx`. New hand-made dialogs since; see A2, A16. |
| A29, A30 | fixed | State text for screen readers on sheet rows; the customer search has a name. |
| A31 to A35 | open by decision | Q-0906 B, "assessed later". Assessed now in A20; the counts have grown. |

Live audit of 2026-11-24: F4 and F6 (EZD-1979) and F8 (EZD-1980) have tickets merged with gate tests; F3 (Projects on
a phone) has a `(width < 768px)` rule now (`components/projects/Projects.module.css:644`). None was re-run here.

## Field pack, field measure and phone screens (S17, S17b, S17c)

| Id | Severity | File:line | Who is affected and how | Fix | Look |
| --- | --- | --- | --- | --- | --- |
| A1 | medium | `app/layout.tsx:16` (no `viewportFit`), `field-pack/FieldPack.module.css:92`, `components/states/Toast.module.css:6`, `components/pwa/DeviceNotices.module.css:32`; no inset at all in `field-pack/LayersSheet.module.css:5-10`, `field-pack/PhotoPanel.module.css:139-150`, `field-pack/StaleActionsSheet.module.css:5-13`, `lazy/phone-3d/PhoneViewer3d.module.css:6-16`, `components/phone/PhoneHeader.module.css:4` | Crew on an iPhone with a home bar, most of all with EZ Draft added to the home screen (the manifest is `standalone`). The three `env(safe-area-inset-bottom)` rules are the old A15 fix, but the page never asks for `viewport-fit=cover`, and without it iOS reports those insets as 0. So the tab bar and bottom sheets get no extra room: the Plan / 3D / Measure / Tasks / Photo labels (12 px text at the foot of a 56 px tab) and the last row of a sheet can sit under the home bar. Read from the code and from how iOS documents the insets; **check on a real iPhone first**. | If the overlap shows on a device: set `viewportFit: 'cover'` and add the bottom inset to the sheets and the 3D viewer, and the top / side insets to the phone header and editor frame (with `cover` the page also runs under the notch, so both must go in together). If no overlap shows, remove the three dead `env()` rules. | Code |
| A2 | medium | `field-pack/plan/PlanViews.tsx:87`, `field-pack/LayersSheet.tsx:24-30`, `field-pack/PhotoPinSheet.tsx:49`, `field-pack/StaleActionsSheet.tsx:75-80` | The opened detail / elevation view and the three bottom sheets are hand-made dialogs. Touch: the Layers, photo pin and "made on an older version" sheets sit fixed over the tab bar (`bottom: 0`, z-index 15 / 16) and do not close on a tap outside, so the tabs cannot be reached until the × is found. VoiceOver, Switch Control and keyboard: focus is not moved into the view or sheet, there is no Escape, focus is not returned, and the detail view says it is modal (`aria-modal`) while the page behind is still reachable. | Build the four on `a11y/InlineDialog.tsx` (EZD-2004), with `outsideCloses` for the three sheets. | Code |
| A3 | low | `field-pack/photo-pins.ts:104-107`, `field-pack/plan/FieldPlan.tsx:240-241` | Crew tapping a photo pin on the plan on a phone. The tap circle is twice the marker's radius, and the radius is 1/50 of the drawing's longer side, so the tap area is 8% of that side: about 31 px across on a 390 px wide phone at the opening zoom (the comment says "a finger wide"). Pins near each other are easy to miss or mis-tap until the crew zooms in. Detail bubbles use 1.5 times the printed bubble; not worked out. | Make the tap circle three times the radius (about 47 px), invisible as now. | Code |
| A4 | low | `field-pack/plan/FieldPlan.module.css:10-13`, `components/phone/PhoneFrame.module.css:1-10` | Crew opening the field pack on an iPad. There is no tablet layout: the phone frame fills the screen and the plan is a fixed 420 px tall. At 1180 × 820 the drawing is a wide 1180 × 420 strip (the room is drawn about 420 px tall, as on a phone); held upright at 768 × 1024 roughly 380 px under it holds only the short lists. The Measure and Photo tabs use the same canvas. Nothing is broken; the bigger screen is not used. No board draws the field pack on an iPad. | Let the plan take the free height on screens taller or wider than a phone (for example the height left after the header, tab bar and one row of the sheet). | Josh (layout) |
| A5 | low | `field-measure/FieldMeasure.module.css:514` | Crew measuring on an iPad held upright (768 or 834 wide). The side-by-side layout of Q-0904 applies only in landscape from 1024 px, so upright the drawing is still full width at 3:2 (about 750 × 500) with the wall field and keypad under it; the 2026-11-27 note that this "still overflows a little" stands. | Either apply the side-by-side layout from 744 px wide, or cap the drawing's height upright. | Josh (layout) |
| A6 | low | `components/phone/OfflineStatusIcon.tsx:81-88` | Crew on any touch screen: the header's offline icon (cloud-off, "stored on this phone", or a number waiting to send) explains itself only through `title`, which shows on mouse hover. A finger gets no explanation of the icon or the number. Screen readers do get the label. | Make the icon a button that shows its existing label text as a short line under the header (no new wording: the label text is already written). | Josh (behaviour) |
| A7 | low | `components/phone/EditorPhoneNotice.tsx:22-39` | Anyone who opens an editor link on a phone (for example from an email): the notice shows, with View 3D when the project is open, but no link to Projects or to this job's field pack, and the phone header has no way back. This is the links half of old A17. | Add two links under the notice. Wording for Josh: "Open field pack" and "Projects". | Josh (wording) |

## Client page on a phone (S18)

| Id | Severity | File:line | Who is affected and how | Fix | Look |
| --- | --- | --- | --- | --- | --- |
| A8 | medium | `components/client/ClientPage.module.css:126-141` (tabs), `:92-124` (menu), `components/client/ClientComments.module.css:17-23,75-85,127-129`; none of the 8 files in `components/client/` has a touch rule or uses the touch class | Clients on their own phones. Design / Plans tabs are about 37 px tall (8 + 10 px padding, 14 px text, 2 px line) and only as wide as the word. In the ⋯ menu the office phone number and email are bare 14 px text links, about 17 px tall and 6 px apart, so a tap meant for the email can dial. Comment pins on the picture are 22 × 22 px; each comment row in the list is about 18 px tall (12 px text, 2 px padding); Reply is 32 px. | Touch-only 44 px rules for the tabs, menu links, comment rows and Reply; an invisible 44 px hit area on the pins (`touch.hitArea`). | Code (touch only) |
| A9 | low | `components/client/ClientPage.tsx:426-448`, `components/client/CompareSheet.tsx:53`, `components/client/ClientPlans.tsx:234-235`, `components/client/ClientComments.tsx:319-331` | Clients using a keyboard or screen reader. The ⋯ menu does not close on Escape or a press outside. The compare sheet and the opened plan sheet say they are modal and do have Escape and move focus in, but Tab walks out into the page behind. A comment pin can only be placed by pressing on the picture, so a keyboard user cannot leave a pinned comment. | Menu: `a11y/use-menu-dismiss.ts`. Sheets: `a11y/InlineDialog.tsx`. Pinned comments from the keyboard would need a control ("Comment on this picture" with no position), which is a design choice. | Code (the keyboard comment control would be Josh) |

## Editor tabs built since 2026-11-27, on iPad

All of these style files have no `@media (any-pointer: coarse)` rule at all, and the listed controls do not carry the
touch class. Spec: 44 px minimum on touch (`vault/spec/sections/11-non-functional-requirements.md:92`).

| Id | Severity | File:line | Who is affected and how | Fix | Look |
| --- | --- | --- | --- | --- | --- |
| A10 | medium | `app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css:144,168,181,420,471,526,559,660,753,845` (854 lines, no touch rule) | iPad, the Render view. Before / After / Split segment 32 px; zoom and tool buttons 32 × 32; buttons 36 px (40 in the action row); text buttons 32 px; comment pins on the picture 26 × 26 and 20 × 20; comment rows are the text plus 2 px padding; the send-link box 32 px. | Touch-only 44 px rules; invisible hit area on the pins. | Code (touch only) |
| A11 | medium | `lazy/render-setup/RenderSetup.module.css:151,191,270,387,405,529,625,908,1063` (1,137 lines, no touch rule) | iPad, Render setup (all three steps). Small buttons 32 px; step buttons 32 px; Next 36 px; name box 36 px; tool buttons 32 px; count select 32 px; Retry 32 px; text links with no padding (about 16 px tall). The alignment handles that must be dragged onto the photo are 28 × 28 px (`:529`), the hardest of these with a finger. | Touch-only 44 px rules; a 44 px invisible hit area on the alignment handles. | Code (touch only) |
| A12 | medium | `lazy/scene-3d/Layers3d.module.css:25,62,111` with `lazy/scene-3d/Layers3d.tsx:109,145`; `lazy/scene-3d/SavedViews.module.css:71,132,223,249`; `lazy/scene-3d/Options3d.module.css:39,88,171,290`; `lazy/scene-3d/Finish3d.module.css:72` | iPad, the 3D tab's side panels (the toolbar and view cube have touch rules and pass). Layer eye buttons are the bare 18 px icon with no padding in rows about 27 px tall; "Show hidden" is 12 px text with no padding. Saved view rows about 29 px; the save-view Cancel / Save about 31 px. Options: links about 22 px, the cost and group buttons are bare text (about 17 and 14 px). Finish "Remove" is bare 12 px text. | Touch-only 44 px rules. | Code (touch only) |
| A13 | medium | `components/supplier/SupplierTags.module.css:15,110-130,176,220,240,407,428,488,553,568,665`, `components/supplier/SupplierFilesPanel.module.css:63,164,218` | iPad, Supplier markup. Tools 32 px; segment and chips about 21 px (3 px padding, 12.5 px text); tags on the rendering about 20 px tall (`:176`) and suggested tags the same (`:488`); Confirm / Skip about 22 px; tag rows 32 px; the report button 32 px; file name and kind boxes 32 px. The tag inspector's buttons are 44 px and pass. | Touch-only 44 px rules; invisible hit area on the tags. | Code (touch only) |
| A14 | medium | `lazy/reference/Markup.module.css:132,217,231,241`; `lazy/reference/ReferencePanel.module.css:118,254,321`; `lazy/reference/ReferenceVersions.module.css:145`; `lazy/reference/LayoutSelect.module.css:10`; `lazy/takeoff-screen/TakeoffScreen.module.css:197,211,245,286`; `components/takeoff/WasteByMaterial.module.css:46`; `components/catalog-drawer/AddProductCard.module.css:42,71,285,335,430,493,561,593` | iPad, Reference, Takeoff and the catalog's add-product and item cards. Reference: markup pins 22 × 22, Post about 22 px, selects about 28 px, version name box 36 px (the markup tools and layer rows carry the touch class and pass). Takeoff: selects and row buttons 36 px, waste boxes 32 px. Catalog card: Close and star 34 px, mode tabs 32 px, chips 30 px, Read 32 px, Add / Save and place about 34 px, and the price-source dot button is 24 × 24 (8 px dot, 8 px padding). | Touch-only 44 px rules. | Code (touch only) |
| A15 | medium | `editor/field-tasks/FieldTasks.module.css:70,224,263,324,333,384,536` (its one touch rule only sets text size, `:522-527`); `editor/field-measurements/FieldMeasurements.module.css:27,50,193,470`; `editor/field-conflicts/FieldConflicts.module.css:28,148,175`; `editor/electrical/ElectricalPanel.module.css:26`, `editor/electrical/LoadCalcInspector.module.css:144`, `editor/electrical/DeviceMenu.module.css:18`; `editor/details/DetailEditor.module.css:230,303,435,598,612,887` (its touch rule at `:844-852` misses these); `lazy/sheets-screen/SheetsScreen.module.css:62,719,980,1023`; `editor/versions/CleanupSheet.module.css:159`; `components/settings/users/Roles.module.css:107`, `components/settings/users/ProjectAccess.module.css:54,70` | iPad, the office side of the field screens and other panels. Field tasks: room and phase rows 32 px, chips about 25 px, tick boxes 16 px, buttons about 32 px, Issue field pack about 35 px. Field measurements and conflicts: icon buttons 32 × 32, filters about 24 px, the inspector's two main buttons 40 px, conflict buttons 32 px. Electrical: circuit selects about 26 px, load calc number boxes about 26 px, the finger-hold device menu rows about 28 px. Detail editor: inspector boxes about 36 px, row boxes about 28 px, layer names about 26 px, the switch 32 × 18, shape menu rows about 30 px, hatch swatches 40 × 30. Sheets: set menu rows 36 px, revision note 32 px, clouds button 32 px, "Remove" bare 12 px text. Cleanup tick box 20 px. Invite / role / project access dialogs: boxes about 37 px, rows about 34 px. | Touch-only 44 px rules (hit areas for tick boxes and switches). | Code (touch only) |

A guard would stop this coming back with each new screen: extend the gate's iPad touch check (EZD-1708) from "rail,
header, edit bar and Settings" to each editor tab's panels, the client page and the field pack tabs, or add a unit check
that a style file with a button or input has a touch rule or uses the touch class. That is one ticket, plain code.

## Keyboard and screen readers, all screens

| Id | Severity | File:line | Who is affected and how | Fix | Look |
| --- | --- | --- | --- | --- | --- |
| A16 | low | `lazy/render-setup/DirectLayer.tsx:251-262` (finish picker), `lazy/render-setup/GenerateButton.tsx:70-99` (extra cost confirm, `role="alertdialog"`), `lazy/scene-3d/SavedViews.tsx:311-323` (save view), `editor/details/PlacePreview.tsx:72-73`, `editor/details/NewDetailDialog.tsx:118-119` | Keyboard and screen-reader users. The render finish picker and the "this costs extra" confirm take no focus, have no Escape and do not return focus (the confirm replaces the Generate button, so focus is simply lost). Save view has Escape but does not return focus. Place preview and New detail say they are modal and have Escape, but Tab walks into the page behind. Same class as old A28, in dialogs built since. | Build them on `a11y/InlineDialog.tsx`. | Code |
| A17 | low | `editor/field-tasks/FieldTasks.tsx:327-332`, `editor/send/Composer.tsx:338-350` | Keyboard users, and iPad users without a mouse: task order in the office Field tasks list and the order of selections in Send to client can be changed only by dragging the row (HTML drag and drop; on an iPad that needs a finger-hold and is easy to miss). There is no key and no button. Settings, Task templates already has arrow keys for the same job (`components/settings/libraries/TaskTemplates.tsx:201-203`). | Add the same arrow-key move to both lists (no visible change). Visible up / down buttons for touch would be a design choice. | Code (buttons would be Josh) |
| A18 | low | `components/settings/code-edition/CodeRules.module.css:58`, `components/catalog-drawer/CatalogDrawer.module.css:167`, `components/catalog-drawer/AddProductCard.module.css:115,331` | Keyboard users: these four text boxes remove the focus ring (`outline: none`) and put nothing in its place (no `:focus-within` on the box that wraps them), so the code-rule search, catalog search, product link box and pasted-text box do not show that they have focus. | A `:focus-within` cobalt ring on the wrapping box, as the other search boxes have. | Code |
| A19 | low | `field-pack/MeasurePanel.tsx` (the measure is taken by pressing on the plan), `field-pack/PhotoPanel.tsx` (pin position), `field-pack/plan/FieldPlan.tsx:296-340` (pan) | Keyboard and Switch Control users on the field pack: the plan can be zoomed with the buttons but not panned, and a measure target or a photo pin position can only be chosen by pressing on the drawing. Rare for a crew phone; noted because the rest of the field pack is reachable. | Leave for v1 unless a user needs it; if wanted, arrow keys pan the plan and Tab walks the measurable walls. | Josh (scope) |

## Contrast, all screens (question 906, due now)

Josh answered 906 with B, "This will be assessed later." `styles/tokens.css` has not changed since, so the 2026-11-27
table stands (recomputed here; every figure matched). AA needs 4.5:1 for text and 3:1 for control outlines.

| Token | On white | On canvas grey | Small text |
| --- | --- | --- | --- |
| `--ez-slate-500` | 5.80 | 5.41 | passes |
| `--ez-slate-450` | 4.83 | 4.51 | passes on white, 4.3 on tints |
| `--ez-slate-400` | 3.88 | 3.62 | fails |
| `--ez-slate-300` | 2.55 | 2.38 | fails |
| `--ez-red` | 4.33 | 4.04 | fails (`--ez-red-text` 6.62) |
| `--ez-amber` | 2.57 | 2.40 | fails (`--ez-amber-text` 6.74, `--ez-amber-strong` 8.39) |
| white on `--ez-amber` | 2.57 | | fails |
| `--ez-border` outline | 1.30 | | fails 3:1 |
| `--ez-divider` outline | about 1.14 | | fails 3:1 |

| Id | Severity | File:line | Who is affected and how | Fix | Look |
| --- | --- | --- | --- | --- | --- |
| A20 | medium | Text colour rules today: `--ez-slate-300` 42 rules in 30 files (27 on 2026-11-27), `--ez-slate-400` 92 rules in 45 files (57), `--ez-red` 40 rules in 34 files (24), `--ez-amber` 3. New since then, for example: `lazy/scene-3d/Layers3d.module.css:83`, `lazy/render-setup/RenderSetup.module.css:163,284`, `components/settings/catalog/CatalogSettings.module.css` (6), `lazy/takeoff-screen/TakeoffScreen.module.css` (2), `editor/field-tasks/FieldTasks.module.css` (2), `lazy/reference/Markup.module.css` (3 red). Field: `field-measure/FieldMeasure.module.css:354,358` (old A10), `field-pack/LayersSheet.module.css:69` (the off switch track, slate-300 on white, 2.55:1 against the 3:1 mark for a control). Outlines: 56 rules draw a full border in `--ez-divider` (lighter than `--ez-border`), some of them on buttons and boxes, for example `RenderView.module.css:471`, `RenderSetup.module.css:151,405`, `editor/field-measurements/FieldMeasurements.module.css:27`. | Low-vision users and iPads outdoors, as old A31 to A35. Assessment: the problem is the same five tokens, but with B in force each new screen copied the light greys, so the count of light text rules grew from 108 to 174 (slate-300, slate-400 and red together) in two weeks. Most are still office-side hints and disabled states (disabled text is exempt). The field pack, the phone 3D viewer, the client page and sign-in use `--ez-slate-500`, `--ez-red-text` and `--ez-amber-text` almost everywhere and pass; the two field exceptions are named at left. So crews in sunlight are mostly fine today; the office editor is where the light text is. | Recommendation, still option A of 906, in two steps so the look is judged once: (1) change the tokens, not the 174 rules: point text uses of slate-300 / slate-400 at slate-500, `--ez-red` text at `--ez-red-text`, and add one input-outline token near slate-400; (2) keep slate-300 only for disabled controls. Josh sees it on one screen (`/dev/tokens`) before it lands. Then a unit check that no `color:` rule uses slate-300 / slate-400 / red / amber outside a disabled state, so it does not grow back. | Josh (shade) |
| A21 | medium | `app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css:546-548`, `components/shell/ClientCommentsList.module.css:82-92` | Everyone, more so low-vision users: a client's comment pin is a white number (12 px on the render, 11 px in the list) on `--ez-amber`, 2.57:1. The number is the only link between the pin on the picture and the comment in the list, and it is hard to read. New since 2026-11-27 and not part of 906. (Staff pins are white on cobalt, 4.98:1, and pass.) | Use `--ez-amber-strong` for the client pin (white on it is 8.39:1), or keep amber and make the number `--ez-ink`. | Josh (colour) |
| A22 | low | `components/client/ClientPage.module.css:88-90` (`.menuButton:hover` outside `(hover: hover)`), `lazy/render-setup/RenderSetup.module.css:1020` | Touch users: two hover styles are not inside `(hover: hover)`, so after a tap the ⋯ button and a render's name can keep their hover look until the next tap elsewhere. Look only; nothing is hidden. | Wrap both in `@media (hover: hover)`, as the project rule says. | Code |

## iPad landscape and upright, checked from the CSS

- Editor: full shell from 1024 px wide at any height, and from 744 px wide when the screen is at least 744 px tall
  (`lib/device/device-layout.ts:4-6`, `components/shell/EditorFrame.module.css:142-203`). That covers every iPad
  full screen in both directions (iPad mini upright is 744 wide). An iPad in Split View at half width (about 590 px
  or less) gets the phone notice (A7 applies to it).
- Field measure: side by side in landscape from 1024 px (old A7), stacked upright (A5).
- Field pack: phone layout at every size (A4).
- Not checkable from code: whether new panels overlap at 1180 × 820 (the live audit's F4, F5, F7 kind of finding).
  The Render view, Render setup, 3D panels, Reference, Supplier markup and Takeoff have had no live iPad look since
  they were built; a short live pass on the iPad profile (as `audit/ui-live-2026-11-24`) would settle it.
