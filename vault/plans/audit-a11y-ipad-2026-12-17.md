# Accessibility and iPad / touch audit, 2026-12-17 (rerun)

Rerun of `vault/plans/audit-a11y-ipad-2026-12-11.md` with the same method. Read from the code only (CSS, components,
service worker rules) on `develop` at `e51173d67`. Nothing was run: no gate, no browser, no device. Sizes are worked
out from the CSS (fixed heights, or padding plus the text's line at about 1.2 times its size), and the safe-area
finding (N1) is read from how iOS documents the insets, so each should be checked on a real iPad or phone before it is
fixed. Contrast figures are worked out from the token values in `styles/tokens.css`. Paths are under `app/src/`.

Looked hardest at code merged since 2026-12-11 (382 commits): the fix tickets EZD-2122 to EZD-2162 and the features
EZD-2113 (countertop delete), 2114 (duct runs), 2115 (detail annotations), 2116 (task photos), 2117 (catalog files),
2120 (saved view warning), 2121 (offline Projects), 2146 (sheet rail buttons), 2148 (lock initials), 2155 (first
cabinet run), 2158 / 2159 (loading screens, in-app links).

How the size findings were found: the 2026-12-11 script (style files with no `@media (any-pointer: coarse)` rule) was
run again, and a finer one was added that lists each button, link, input, select and text area whose own class is in
no touch rule and which does not carry the shared touch class (`styles/touch.module.css`); the rules were then read.
95 of the 200 style files have a touch rule now (67 of 196 on 2026-12-11).

**Result: of the 22 findings of 2026-12-11, 16 are fixed, 2 are fixed with a leftover picked up below (A1 in N1, A14
in N8), 3 are fixed in part (A9, A17, A20) and 1 is open by decision (A19). None regressed. 12 new findings (N1 to N12): 0 high, 3 medium, 9 low.** 9 are plain fixes; 6 items need a decision
(N2, N4, N10, and the open parts of A9, A17 and A20).

## What passed (checked again)

- Pinch zoom is not blocked (`app/layout.tsx:20` sets the theme colour and `viewportFit` only).
- Typed text is 16 px on touch (`styles/globals.css:9-15`).
- Every `:hover` style is inside `(hover: hover)`, and a test now holds it for every stylesheet
  (`styles/ezd-2136-hover-css.test.ts`).
- Names: the unnamed-control scan found no icon-only button without a name and no image without `alt`.
- Reading text: no `color:` rule uses `--ez-slate-300`, `--ez-slate-400`, `--ez-red` or `--ez-amber` outside a
  disabled state (27 rules left, all disabled states), held by `styles/text-contrast-css.test.ts`.
- The new dialogs and sheets since 2026-12-11 are on `a11y/InlineDialog.tsx`; the saved view warning (EZD-2120) uses
  the shared confirm dialog (`lazy/scene-3d/SavedViews.tsx`).
- Loading screens (EZD-2158) are marked busy and hidden from screen readers (`components/states/Skeleton.tsx:11,23`).
- New controls with their own touch rules or the touch class: the phone notice links
  (`components/phone/EditorPhoneNotice.tsx:51-67`), the offline icon button
  (`components/phone/OfflineStatusIcon.module.css:10-13`), Auto-fill run
  (`lazy/cabinet-run/CabinetRunView.module.css:500`), the sheet rail's Symbol key menu rows
  (`lazy/sheets-screen/SheetsScreen.module.css:1048`), phone task photo thumbnails
  (`field-pack/TasksPanel.module.css:223`), office task photo thumbnails (64 px, `editor/field-tasks/FieldTasks.module.css:577-592`).

## 1. The 2026-12-11 findings

| Id | Now | Ticket | Checked at |
| --- | --- | --- | --- |
| A1 | fixed for the parts it named; see N1 for the screens it did not name | EZD-2122 | `app/layout.tsx:20` (`viewportFit: 'cover'`); bottom inset on `field-pack/FieldPack.module.css:100`, `field-pack/LayersSheet.module.css:11`, `field-pack/PhotoPanel.module.css:151`, `field-pack/StaleActionsSheet.module.css:14`, `lazy/phone-3d/PhoneViewer3d.module.css:15,148`; top and side insets on `components/phone/PhoneHeader.module.css:6-7`, `components/shell/EditorFrame.module.css:10`, `lazy/phone-3d/PhoneViewer3d.module.css:25-26`. Not re-checked on a device. |
| A2 | fixed | EZD-2123, EZD-2162 | `field-pack/plan/PlanViews.tsx:90`, `field-pack/LayersSheet.tsx:30-33`, `field-pack/PhotoPinSheet.tsx:52-55`, `field-pack/StaleActionsSheet.tsx:78-81` (all `InlineDialog`, the three sheets with `outsideCloses`). |
| A3 | fixed | EZD-2124 | `field-pack/photo-pins.ts:111-114` (tap circle three times the pin radius, about 47 px at 390 px wide). |
| A4 | fixed | EZD-2141 (Q-0926) | `field-pack/plan/FieldPlan.module.css:27-34`, `field-pack/FieldPack.module.css:62`. |
| A5 | fixed | EZD-2142 (Q-0927) | `field-measure/FieldMeasure.module.css:516` (side by side from 744 × 744, either way up). |
| A6 | fixed | EZD-2143 (Q-0928) | `components/phone/OfflineStatusIcon.tsx:132-166` (a button; a tap shows the label as a line under the header). |
| A7 | fixed | EZD-2144 (Q-0929) | `components/phone/EditorPhoneNotice.tsx:50-68`. |
| A8 | fixed | EZD-2125 | `components/client/ClientPage.module.css:432-442`, `components/client/ClientComments.module.css:232-247`, `components/client/ClientComments.tsx:352` (pin hit area). |
| A9 | fixed, except the optional part: a pinned comment still cannot be placed from the keyboard | EZD-2126 | Menu `components/client/ClientPage.tsx:450`; sheets `components/client/CompareSheet.tsx:130`, `components/client/ClientPlans.tsx:225`. Still pointer only: `components/client/ClientComments.tsx:320-331`. No decision recorded. |
| A10 | fixed | EZD-2127 | `app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css:862-905`. |
| A11 | fixed | EZD-2128 | `lazy/render-setup/RenderSetup.module.css:1143-1195` (alignment handles `:1185-1189`). |
| A12 | fixed | EZD-2129 | `lazy/scene-3d/Layers3d.tsx:91,100,127,136,154` (touch class), `lazy/scene-3d/SavedViews.module.css:288-303`, `lazy/scene-3d/Options3d.module.css:304-318`, `lazy/scene-3d/Finish3d.module.css:86-88`. |
| A13 | fixed | EZD-2130 | `components/supplier/SupplierTags.module.css:688`, `components/supplier/SupplierFilesPanel.module.css:248`. |
| A14 | fixed; one new link in the same card is under 44 px (N8) | EZD-2131 | `lazy/reference/Markup.module.css:314`, `lazy/reference/ReferencePanel.module.css:387`, `lazy/reference/ReferenceVersions.module.css:175`, `lazy/reference/LayoutSelect.module.css:21`, `lazy/takeoff-screen/TakeoffScreen.module.css:304`, `components/takeoff/WasteByMaterial.module.css:112`, `components/catalog-drawer/AddProductCard.module.css:727`. |
| A15 | fixed | EZD-2132 | `editor/field-tasks/FieldTasks.module.css:610`, `editor/field-tasks/FieldTasks.tsx:392` (tick hit area), `editor/field-measurements/FieldMeasurements.module.css:626`, `editor/field-conflicts/FieldConflicts.module.css:212`, `editor/electrical/ElectricalPanel.module.css:358`, `editor/electrical/LoadCalcInspector.module.css:364`, `editor/electrical/DeviceMenu.module.css:62`, `editor/details/DetailEditor.module.css:1166`, `lazy/sheets-screen/SheetsScreen.module.css:1048`, `editor/versions/CleanupSheet.tsx:188`, `components/settings/users/Roles.module.css:250`, `components/settings/users/ProjectAccess.module.css:157`. |
| A16 | fixed | EZD-2133 | `lazy/render-setup/DirectLayer.tsx:255`, `lazy/render-setup/GenerateButton.tsx:90`, `lazy/scene-3d/SavedViews.tsx:332`, `editor/details/PlacePreview.tsx:73`, `editor/details/NewDetailDialog.tsx:119`. |
| A17 | fixed for the keyboard; touch part open for Field tasks only | EZD-2134 | Arrow keys: `editor/field-tasks/FieldTasks.tsx:242-252`, `editor/send/Composer.tsx:353-369`. Send to client also has visible ↑ ↓ buttons (`editor/send/Composer.tsx:392-409`); the Field tasks list has none, so on an iPad with no keyboard a task moves only by finger-hold drag (`editor/field-tasks/FieldTasks.tsx:364-369`). No decision recorded. |
| A18 | fixed | EZD-2135 | `components/settings/code-edition/CodeRules.module.css:54`, `components/catalog-drawer/CatalogDrawer.module.css:167`, `components/catalog-drawer/AddProductCard.module.css:111,336`. |
| A19 | open by decision | Q-0930 (left for later, no ticket in v1) | `field-pack/MeasurePanel.tsx`, `field-pack/PhotoPanel.tsx`, `field-pack/plan/FieldPlan.tsx` unchanged. |
| A20 | text fixed; outline part done for buttons and boxes that used the divider grey, open for text boxes | EZD-2139 (Q-0924) | Text: see "What passed". Field exceptions fixed: `field-measure/FieldMeasure.module.css:354,358` (slate-500), `field-pack/LayersSheet.module.css:65-70` (switch track `--ez-input-outline`, 3.35:1). Open: 79 text-box rules are still outlined in `--ez-border` (1.30:1 against the 3:1 mark), for example `components/auth/auth.module.css:65`, `components/client/SignatureCard.module.css:46`, `components/client/ClientComments.module.css:151`, `field-measure/FieldMeasure.module.css:102,281`, `field-pack/MeasurePanel.module.css:150`, `field-pack/PhotoPanel.module.css:89`; and one text area in the divider grey, `lazy/render-setup/RenderSetup.module.css:670-674`. Q-0924 named only the divider outline, so the `--ez-border` boxes are a new question. |
| A21 | fixed | EZD-2140 (Q-0925) | `RenderView.module.css:546-548`, `components/shell/ClientCommentsList.module.css:92-93`, `components/client/ClientComments.module.css:30,99` (`--ez-amber-strong`, white 8.39:1). The same white-on-amber is back in a new place (N2). |
| A22 | fixed | EZD-2136 | `styles/ezd-2136-hover-css.test.ts` scans every stylesheet. |

The guard suggested on 2026-12-11 (one check that every style file with a control has a touch rule or the touch
class) was not built: each fix has its own test (`styles/ezd-2127-touch-css.test.ts` to `ezd-2132`), so a new screen
is still not held. See N12.

The 2026-11-27 rows that were "open by decision" (old A10, A31 to A35) are closed by EZD-2139. Old A28 (hand-made
dialogs) stays fixed; no new hand-made dialog was found.

## 2. New findings in code merged since 2026-12-11

| Id | Severity | Where | Who is affected | What happens |
| --- | --- | --- | --- | --- |
| N1 | medium | `app/layout.tsx:20`; no inset on `components/phone/PhoneFrame.module.css:12-17`, `field-pack/FieldPack.module.css:95-101` (bottom only), `field-pack/plan/PlanViews.module.css:4-21,81-85`, `field-pack/PlanPanel.module.css:42-48`, `field-measure/FieldMeasure.module.css:141-146,383-390`, `components/client/ClientPage.module.css:2-16,210-216`, `components/client/ClientPlans.module.css:75-90`, `components/client/CompareSheet.module.css:3-11`, `components/auth/auth.module.css`, `components/shell/EditorFrame.module.css:10` (no bottom) | Touch: iPhone with a notch or home bar, iPad with a home bar | EZD-2122 turned on `viewport-fit=cover` for every page (it is in the root layout), but added insets only to the phone header, the editor frame's top and sides, the 3D viewer, the field tab bar and the three sheets. With `cover` iOS no longer keeps a page clear of the notch and home bar by itself, so every other screen now has to do it. Held sideways, the field pack's lists and tab bar, field measure, the client page and sign-in run under the notch. Upright, the field pack's opened detail view (its zoom buttons at 12 px from the foot), the last keypad row of field measure, the client's Approve bar (12 px from the foot) and the client's full-screen plan and compare sheets sit in the home-bar strip; the editor's bottom status bar does on an iPad. The "could not load, Retry" line is fixed at 88 px, which was 31 px above the tab bar and now touches it on a home-bar phone (57 px bar plus 34 px inset). Read from the code; **check on a real iPhone, upright and sideways, before fixing.** |
| N2 | medium | `components/projects/Projects.module.css:237-251` (EZD-2148), `editor/lock-ui/LockUi.module.css:65-68` | Contrast: everyone, more so low vision | The initials of the member who holds a project's lock are white 11 px text on `--ez-amber`, 2.57:1 (4.5:1 needed). It is the same pair Q-0925 changed for client comment pins. The Projects card badge is new; the editor's avatar is the older one it copies. |
| N3 | low | `components/projects/ProjectCard.tsx:106-115` | Screen reader, touch | The badge's name for a screen reader is only the member's name ("Dana Ruiz"), with nothing saying that person is editing; a finger gets no explanation (the name is a `title`, hover only). |
| N4 | medium | `lazy/countertops/CountertopsView.tsx:283-301,330-333`; `editor/ProjectEditor.tsx:344-352` | Touch: iPad with no keyboard | EZD-2113 added delete for a countertop piece, seam or cutout on the Delete / Backspace key only. The tablet edit bar (Undo, Redo, Delete, board S03dTablet) shows only over the plan and works on the plan's selection, and the Countertops screen keeps its own selection, so on an iPad without a keyboard a top, seam or cutout cannot be deleted at all. |
| N5 | low | `lazy/cabinet-run/CabinetLibrary.tsx:213-216,247-256`; `lazy/cabinet-run/CabinetRunView.tsx:813-830` | Keyboard, iPad | EZD-2155 starts a wall's first run by dragging a library box onto the wall (HTML drag: a finger-hold on an iPad, nothing from a keyboard) or with Auto-fill run. The tap / Enter on a library row that adds a box (old A20) is off while there is no run, so one chosen box cannot start a run without a drag. Auto-fill run does work by tap. |
| N6 | low | `lazy/sheets-screen/SheetRail.tsx:120-180,277` | Keyboard, screen reader | The Symbol key button's menu (EZD-2146) says it is a menu (`role="menu"`, `menuitemradio`) but has no arrow keys, Tab walks out and leaves it open, and the rail button does not say it opens a menu (pressed state only). Escape and a press outside do close it. The shared menu (`components/menu/Menu.tsx:170-205`) does all of this. |
| N7 | low | `field-pack/TaskPhotos.tsx:114-152` | Keyboard, VoiceOver, Switch Control | Opening a task photo on the phone replaces the thumbnails with the large photo, so the thumbnail that had focus is gone and focus drops to the top of the page; closing it does the same. No Escape. |
| N8 | low | New: `components/catalog-drawer/FieldRows.tsx:471-479` with `components/catalog-drawer/AddProductCard.module.css:473` ("Open file", EZD-2117). Older, found by the finer scan: `components/shell/ClientCommentsList.module.css:18-27,51` (`ClientCommentsList.tsx:80,94,118,165`), `components/notifications/NotificationBell.module.css:68`, `editor/check/CheckResultsPanel.module.css:236`, `editor/conflicts/ConflictPanel.module.css:219`, `lazy/my-profile/my-profile.module.css:155`, `editor/versions/VersionsPanel.module.css:190`, `editor/layers/LeftPanel.module.css:191-192` (`editor/layers/RoomFields.tsx:130,407`), `editor/ceiling/RoomCeiling.module.css:72`, `lazy/fixtures-panel/FixturesPanel.module.css:95`, `components/settings/libraries/Libraries.module.css:386,424-425,456` (`TaskTemplates.tsx:270,304,332,344`), `lazy/sheets-screen/SheetsScreen.module.css:771`, `editor/details/DetailEditor.module.css:1081` | Touch: iPad | Controls still under 44 px on touch with no touch rule and no touch class. Bare text links and buttons (about 16 to 18 px tall): the catalog card's Open file, the client comments list's Back, Retry and place links, the notification panel's link, the issued file link on Sheets, the detail status bar's warning count, Task templates' text links. Small icon buttons: Task templates' handle and row buttons (2 px padding), the check results close (4 px), the conflict panel close (36 px). Boxes about 29 to 39 px: My profile (38 px), Versions name, room name and type, ceiling type, fixture boxes, Task templates' phase name. |
| N9 | low | `editor/details/DetailEditor.module.css:853,957,986,1091` | Touch: iPad with a trackpad or mouse attached | Four of the detail editor's touch rules use `(pointer: coarse)`, which is false while a trackpad is the main pointer, so with a Magic Keyboard on, the tool buttons, rows and warning markers go back to desktop size although fingers still work. Every other file uses `(any-pointer: coarse)`. |
| N10 | low | `components/states/StateButton.module.css:29-34`, `components/catalog-drawer/AddProductCard.module.css:607`, `lazy/sheets-screen/SheetsScreen.module.css:620`, `lazy/reference/Markup.module.css:142,296`, `editor/tools/DrawingTools.module.css:80` | Contrast | White text on `--ez-red` is 4.33:1, just under 4.5:1: the red danger buttons, the catalog's delete confirm, the Sheets check gate, the Reference markup pin numbers (12 and 11 px) and a drawing pill. EZD-2139's check reads `color:` rules only, so text on a red background is not held. |
| N11 | low | `lazy/countertops/CountertopsView.module.css:156`, `editor/import-review/ImportReview.module.css:319`, `lazy/sheets-screen/SheetsScreen.module.css:340-341` | Contrast (check only) | The pale-text check does not read `fill:`. Today the three uses are a red mark, a see-through underlay and the sheet watermark (meant to be faint), so nothing is wrong yet; SVG text in the pale greys would pass the check. |
| N12 | low | `styles/ezd-2127-touch-css.test.ts` to `styles/ezd-2132-touch-css.test.ts`; `app/e2e/accessibility.spec.ts` | Touch (process) | Each touch fix pins its own selectors; nothing fails when a new screen ships a small control (N8's Open file link came in after EZD-2131 fixed the same card). |

### Fixes

**N1.** Add the insets where `cover` now needs them, in one ticket: left and right insets on the phone frame's
scrolling area and the field tab bar; top, side and bottom insets on the field pack's opened detail view (header and
zoom buttons); the bottom inset under field measure's keypad and under the client page's Approve bar; top and side
insets on the client page header and its two full-screen sheets; side insets on the sign-in card; the bottom inset on
the editor frame; and lift the Retry line by the bottom inset. All are `env(safe-area-inset-*, 0px)` additions, so
nothing moves on a screen with no notch. Extend `field-pack/safe-area-insets-css.test.ts` to these files.

**N2.** Use `--ez-amber-strong` behind the white initials in both places (white on it is 8.39:1), as Q-0925 settled
for comment pins; the ring (`box-shadow`) follows.

**N3.** Give the badge the existing text "{name} · Editing" (`office.lock.presence_editing`) as its `aria-label` and
`title`. No new wording, nothing visible changes.

**N4.** Show the tablet edit bar on the Countertops screen with Undo, Redo and Delete wired to the countertop pick
(the same `deleteSelected` the key calls), as board S03dTablet draws the bar. No new control is invented.

**N5.** With no run on the floor and a wall selected on the plan, a tap, Enter or Space on a library row starts the
run on that wall with that box (the same change the drop makes); with no wall selected it shows the existing
"select a wall" line. Nothing visible changes.

**N6.** Build the Symbol key menu on the shared menu helper (`a11y/use-menu-dismiss.ts`, as the client page menu
does): arrow keys, Tab closes it, and `aria-haspopup` / `aria-expanded` on the rail button.

**N7.** On open, move focus to the Close button; on close (button, tap on the photo, or Escape) return it to the
thumbnail that opened it.

**N8.** Touch-only 44 px rules (or the shared touch class) for the listed controls; desktop sizes unchanged.

**N9.** Change the four rules to `(any-pointer: coarse)`.

**N10.** Use `--ez-red-text` as the background behind white text (6.62:1), the same move EZD-2140 made for amber, and
extend the contrast check to white text on a red or amber background.

**N11.** Extend `paleTextRules` in `styles/css-colour-rules.ts` to `fill:` on text selectors, with the three uses
above allowed by name.

**N12.** One unit check: every button, link, input, select and text area in a component either carries the touch
class or has a class that appears in an `(any-pointer: coarse)` rule or already sets `min-height` to the touch
target; N8's list is the starting allow-list, emptied as N8 lands.

## 3. Plain fix or needs a decision

**PLAIN FIX** (no look, layout, rule or wording change to decide)

| Id | Severity | What |
| --- | --- | --- |
| N1 | medium | Safe-area insets on the screens EZD-2122 did not cover (check on a device first) |
| N3 | low | Lock badge named with the existing "{name} · Editing" text |
| N5 | low | Tap or Enter on a library row starts the first cabinet run on the selected wall |
| N6 | low | Symbol key menu on the shared menu helper |
| N7 | low | Task photo: focus to Close, back to the thumbnail, Escape |
| N8 | low | 44 px touch rules for the leftover small controls |
| N9 | low | Detail editor's four `(pointer: coarse)` rules to `(any-pointer: coarse)` |
| N11 | low | Pale-text check also reads `fill:` |
| N12 | low | One touch-target check for every control, so new screens are held |

**NEEDS A DECISION**

| Id | Severity | Question | Recommendation |
| --- | --- | --- | --- |
| N2 | medium | Lock-holder initials are white on amber (2.57:1) | Darker amber (`--ez-amber-strong`), the choice already made for comment pins (Q-0925) |
| N4 | medium | Countertop pieces, seams and cutouts cannot be deleted on an iPad with no keyboard | Show the tablet edit bar (Undo, Redo, Delete) on the Countertops screen, as S03dTablet draws it; no new control |
| N10 | low | White text on red buttons and pins is 4.33:1 | Darker red (`--ez-red-text`) behind white text; the red stays for borders and marks |
| A20 (rest) | low | Text boxes are outlined in the light border grey (1.30:1), 79 rules | Use `--ez-input-outline` on text boxes of the field pack, field measure, client page and sign-in only (sunlight and public pages); leave the office editor as the mockups draw it |
| A17 (rest) | low | Field tasks order on an iPad with no keyboard is finger-hold drag only | Add the same ↑ ↓ buttons Send to client already has, shown on touch only |
| A9 (rest) | low | A client cannot place a pinned comment from the keyboard | Leave for v1 (clients comment by touch; a general comment box is on the page); the same call as Q-0930 |

Open by decision, no action: A19 (Q-0930).

## iPad landscape and upright, checked from the CSS

- Editor: unchanged (`lib/device/device-layout.ts`, `components/shell/EditorFrame.module.css`); the frame now adds
  the top and side insets (`:10`), not the bottom (N1).
- Field measure: side by side on any iPad, either way up (`field-measure/FieldMeasure.module.css:516`).
- Field pack: the plan fills the free height from 744 × 744 (`field-pack/plan/FieldPlan.module.css:27-34`).
- Not checkable from code: whether panels overlap at 1180 × 820, and N1 on a real notch. The Render view, Render
  setup, 3D panels, Reference, Supplier markup and Takeoff still have had no live iPad look since they were built.
