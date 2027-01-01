// EZD-726 (03b Architecture rule 3; 03d sheet_set; S13 Decisions 8 and 10; 13b R3): a sheet set is a model object,
// frozen, reverted and diffed with the model. The 03d sheet_set row gives its fields. A set belongs to the whole
// project, so, like a floor, it names no level. EZD-3088a (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and
// paper"; audit decision 4 and spec Q1; AC-EZD-3088a-1): either kind is 8 1/2 x 11 (letter), 11x17 or 24x36; the
// permit set is no longer forced to 24x36. Widening the size list keeps every stored set valid, so the schema version
// stays (migrate.ts rule).
import * as z from 'zod/mini';
import { pointSchema, polygonSchema } from './common';
import { noteTextSchema, textCharsOk } from './text';
import { MODEL_LAYERS } from '../drawing/model-layers';

export const SHEET_SET_KINDS = ['permit', 'client'] as const;
export type SheetSetKind = (typeof SHEET_SET_KINDS)[number];
export const SHEET_SIZES = ['24x36', '11x17', '8.5x11'] as const;
export type SheetSize = (typeof SHEET_SIZES)[number];
export const KEY_PLACEMENTS = ['every_sheet', 'cover_only'] as const;
export type KeyPlacement = (typeof KEY_PLACEMENTS)[number];

// A set is small; the cap keeps one stored object bounded.
export const SHEET_SET_SHEETS_MAX = 500;

// EZD-703 (03b rule 3 "sheets, viewports ... are model objects"; 03c sheet "viewports, scale"; S13 Rail: Viewport;
// 09h "Scales per viewport"): a set's viewports, each on one sheet of the set (by its number, since sheets are not
// stored objects yet, EZD-701), held on the set object. The field is optional so every stored set stays valid and the
// schema version stays (migrate.ts rule); a sheet whose viewports were never changed shows its default viewports
// (app/src/lib/sheets/viewport.ts). A plan viewport draws one floor (`level`, null for the lowest) in one view; an
// elevation viewport draws nothing until the elevations sheet (EZD-707).
// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as
// true vector lines with hidden lines removed"; AC-EZD-3095-1): a '3d' viewport draws the hidden-line drawing of one
// saved 3D view (camera_view, by `savedView`). Only the reference is stored, never the linework (spec "Storage").
export const VIEWPORT_KINDS = ['plan', 'elevation', '3d'] as const;
export type ViewportKind = (typeof VIEWPORT_KINDS)[number];
export const SHEET_VIEWS = ['existing', 'demo', 'proposed'] as const;
export type SheetView = (typeof SHEET_VIEWS)[number];
// Architectural scales, inches on paper per foot, and not to scale.
export const VIEWPORT_SCALES = ['1/8', '3/16', '1/4', '3/8', '1/2', '3/4', '1', '1-1/2', '3', 'nts'] as const;
export type ViewportScale = (typeof VIEWPORT_SCALES)[number];
export const SHEET_SET_VIEWPORTS_MAX = 500;
const SHEET_NUMBER_MAX = 16;

export const viewportSchema = z.strictObject({
  id: z.uuid(),
  sheet: z.string().check(z.minLength(1), z.maxLength(SHEET_NUMBER_MAX)),
  kind: z.enum(VIEWPORT_KINDS),
  level: z.nullable(z.uuid()),
  view: z.enum(SHEET_VIEWS),
  scale: z.enum(VIEWPORT_SCALES),
  // EZD-707 (R24 "any other wall is added with Add elevation"): the walls an elevation viewport draws after the walls
  // its floor generates (the elevations sheet, packages/geometry elevations/wall-elevation.ts), in the order added.
  // Optional, so every stored viewport stays valid and the schema version stays.
  walls: z.optional(z.array(z.uuid()).check(z.maxLength(SHEET_SET_VIEWPORTS_MAX))),
  // EZD-3095: the saved 3D view (camera_view id) a '3d' viewport draws; only a '3d' viewport carries one, and it always
  // does. Optional, so every stored viewport stays valid and the schema version stays (migrate.ts rule).
  savedView: z.optional(z.uuid()),
}).check(z.refine((v) => (v.kind === '3d') === (v.savedView !== undefined)));
export type Viewport = z.infer<typeof viewportSchema>;

// EZD-708c (S06 Controls "Add to E2.0 | Inspector, bottom | Places/updates panel schedule and load calc on sheet
// E2.0. | Edit model. If already placed, label reads "Update E2.0""; AC-EZD-708c-1, -2): what Add to E2.0 placed on
// the panel sheet, one entry per panel, in the order placed. Each entry holds the printed cells as the browser made
// them (app/src/lib/sheets/panel-sheet-table.ts), so the preview and the PDF print the same text (R7) and the sheet
// keeps what was placed until Update is pressed. Optional, so every stored set stays valid and the schema version
// stays (migrate.ts rule).
export const PANEL_SHEET_ENTRIES_MAX = 16;
export const PANEL_SHEET_ROWS_MAX = 200;
export const PANEL_SHEET_CELLS_MAX = 8;
const PANEL_SHEET_TEXT_MAX = 200;
const panelSheetRows = z
  .array(
    z
      .array(z.string().check(z.maxLength(PANEL_SHEET_TEXT_MAX)))
      .check(z.minLength(1), z.maxLength(PANEL_SHEET_CELLS_MAX)),
  )
  .check(z.maxLength(PANEL_SHEET_ROWS_MAX));
export const panelSheetEntrySchema = z.strictObject({
  panelId: z.uuid(),
  // The panel header, e.g. "Panel A · 200A main".
  title: z.string().check(z.minLength(1), z.maxLength(PANEL_SHEET_TEXT_MAX)),
  // One row per space, its cells in the schedule's column order.
  schedule: panelSheetRows,
  // Open spaces; null while the panel's spaces are not set.
  spacesLeft: z.nullable(z.number().check(z.int(), z.minimum(0))),
  // One row per load calc line, then amps and service; empty when the load calc is not complete.
  loadCalc: panelSheetRows,
});
export type PanelSheetEntry = z.infer<typeof panelSheetEntrySchema>;

// EZD-724 (S13 Decision 3 "'All dimensions typed' is a warning in the checklist, not a gate. It dismisses with one
// click and clears when the set is issued"; 13b R3; vault/build/assumptions/EZD-724.md Settled): the drawn-only
// dimensions the set's "All dimensions typed" warning no longer shows, by dimension id. Dismiss stores the ones it
// showed; an issue adds the ones still showing. Optional, so every stored set stays valid and the schema version
// stays (migrate.ts rule).
export const ACKNOWLEDGED_DIMENSIONS_MAX = 5000;

// EZD-704 (S13 Rail controls "Revision cloud | Manual cloud", "Keynote | Places keynote", "Text (T) | Places text",
// "Callout | Places a section / elevation / detail callout"; S13 Permissions "Edit sheets (... clouds, keynotes, text,
// callouts ...)"; 03b rule 3; vault/build/assumptions/EZD-704.md Settled): the notes placed on a sheet with the sheet
// rail, held on the set like its viewports (sheets are not stored objects yet), each on one sheet of the set by its
// number. Places are paper inches from the sheet's top-left corner (y down), so a note prints at its paper size at any
// viewport scale (S13 Validation "Text and symbols print at fixed paper size at any scale").
// - text: a note (one or more lines).
// - keynote: its number on the sheet (1, 2, 3 ... ; each number once per sheet) and its one-line text, which the
//   sheet's KEYNOTES block lists.
// - callout: a section, elevation or detail marker with its number and the sheet of the set it points to.
// - cloud: a manual revision cloud's outline (the cloud shape only; EZD-718 adds the delta and revision number).
// Optional, so every stored set stays valid and the schema version stays (migrate.ts rule).
export const SHEET_ANNOTATION_KINDS = ['text', 'keynote', 'callout', 'cloud'] as const;
export type SheetAnnotationKind = (typeof SHEET_ANNOTATION_KINDS)[number];
export const CALLOUT_KINDS = ['section', 'elevation', 'detail'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];
export const SHEET_ANNOTATIONS_MAX = 2000;
export const KEYNOTE_TEXT_MAX = 200;
export const KEYNOTE_NUMBER_MAX = 999;
export const CALLOUT_LABEL_MAX = 4;
const CLOUD_CORNERS_MAX = 200;

// EZD-718 (09h Revision rules; Q-0200; vault/build/assumptions/EZD-718.md Settled rows "Clouds added or removed by
// hand", "Revision log rows"): what the permit set holds for the revision being drafted. Both are keyed by that
// revision's number, so nothing is cleared at a send: a later revision simply does not match.
// - hiddenClouds: automatic clouds removed by hand, by the changed object's (or sheet note's) id.
// - revisionNote: the note typed under the draft row of the revision log, which the send stores as the revision's
//   description (permit_revision.description, 1 to 500 characters).
export const REVISION_NUMBER_MAX = 999;
export const HIDDEN_CLOUDS_MAX = 5000;
export const REVISION_NOTE_MAX = 500;
export const hiddenCloudSchema = z.strictObject({
  rev: z.int().check(z.minimum(1), z.maximum(REVISION_NUMBER_MAX)),
  id: z.uuid(),
});
export type HiddenCloud = z.infer<typeof hiddenCloudSchema>;
export const revisionNoteSchema = z.strictObject({
  rev: z.int().check(z.minimum(1), z.maximum(REVISION_NUMBER_MAX)),
  text: z
    .string()
    .check(
      z.minLength(1),
      z.refine((s) => [...s].length <= REVISION_NOTE_MAX && s.length <= REVISION_NOTE_MAX),
      z.refine((s) => textCharsOk(s, false) && hasInk(s)),
    ),
});
export type RevisionNote = z.infer<typeof revisionNoteSchema>;

const hasInk = (s: string) => /[^\s]/.test(s);
export const keynoteTextSchema = z
  .string()
  .check(
    z.minLength(1),
    z.refine((s) => [...s].length <= KEYNOTE_TEXT_MAX),
    z.refine((s) => textCharsOk(s, false) && hasInk(s)),
  );
const sheetNumberSchema = z.string().check(z.minLength(1), z.maxLength(SHEET_NUMBER_MAX));
const base = { id: z.uuid(), sheet: sheetNumberSchema };

export const sheetAnnotationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('text'), at: pointSchema, text: noteTextSchema }),
  z.strictObject({
    ...base,
    kind: z.literal('keynote'),
    at: pointSchema,
    number: z.int().check(z.minimum(1), z.maximum(KEYNOTE_NUMBER_MAX)),
    text: keynoteTextSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal('callout'),
    at: pointSchema,
    callout: z.enum(CALLOUT_KINDS),
    label: z.string().check(z.minLength(1), z.maxLength(CALLOUT_LABEL_MAX), z.refine((s) => textCharsOk(s, false) && hasInk(s))),
    target: sheetNumberSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal('cloud'),
    boundary: polygonSchema.check(z.maxLength(CLOUD_CORNERS_MAX)),
    // EZD-718 (Q-0200; vault/build/assumptions/EZD-718.md Settled "Clouds added or removed by hand"): the revision the
    // cloud was drawn in, whose delta and number it shows. Optional: a cloud stored before has none and shows the
    // revision being drafted.
    rev: z.optional(z.int().check(z.minimum(0), z.maximum(REVISION_NUMBER_MAX))),
  }),
]);
export type SheetAnnotation = z.infer<typeof sheetAnnotationSchema>;

// Each keynote number once per sheet.
function keynotesUnique(list: readonly SheetAnnotation[]): boolean {
  const seen = new Set<string>();
  for (const a of list) {
    if (a.kind !== 'keynote') continue;
    const k = `${a.sheet}\u0000${a.number}`;
    if (seen.has(k)) return false;
    seen.add(k);
  }
  return true;
}

export const sheetSetDataSchema = z
  .strictObject({
    kind: z.enum(SHEET_SET_KINDS),
    // The ids of the set's sheet objects, in set order.
    sheetIds: z.array(z.uuid()).check(z.maxLength(SHEET_SET_SHEETS_MAX)),
    size: z.enum(SHEET_SIZES),
    keyPlacement: z.enum(KEY_PLACEMENTS),
    submittalProfileId: z.nullable(z.uuid()),
    lastIssuedVersionId: z.nullable(z.uuid()),
    viewports: z.optional(z.array(viewportSchema).check(z.maxLength(SHEET_SET_VIEWPORTS_MAX))),
    // The sheets whose viewports were changed: theirs are the stored ones (none, when all were removed); every other
    // sheet shows its defaults. A sheet with a stored viewport counts as changed too.
    viewportSheets: z.optional(
      z
        .array(z.string().check(z.minLength(1), z.maxLength(SHEET_NUMBER_MAX)))
        .check(z.maxLength(SHEET_SET_SHEETS_MAX)),
    ),
    panelSheets: z.optional(z.array(panelSheetEntrySchema).check(z.maxLength(PANEL_SHEET_ENTRIES_MAX))),
    acknowledgedDimensions: z.optional(z.array(z.uuid()).check(z.maxLength(ACKNOWLEDGED_DIMENSIONS_MAX))),
    annotations: z.optional(z.array(sheetAnnotationSchema).check(z.maxLength(SHEET_ANNOTATIONS_MAX))),
    hiddenClouds: z.optional(z.array(hiddenCloudSchema).check(z.maxLength(HIDDEN_CLOUDS_MAX))),
    revisionNote: z.optional(revisionNoteSchema),
    // EZD-3082 (spec "Sheets and export" row X1 "Custom: the current layer combination"; AC-EZD-3082-1 to -3): the
    // Plan's layer combination as last saved on opening X-1, the layers X-1 prints (all dark). Optional: a set stored
    // before has none and X-1 prints all ten layers (sheet-layers.ts customSheetLayers).
    customLayers: z.optional(z.array(z.enum(MODEL_LAYERS)).check(z.maxLength(MODEL_LAYERS.length))),
  })
  .check(
    z.refine((d) => new Set(d.sheetIds.map((id) => id.toLowerCase())).size === d.sheetIds.length),
    z.refine(
      (d) =>
        d.viewports === undefined ||
        new Set(d.viewports.map((v) => v.id.toLowerCase())).size === d.viewports.length,
    ),
    z.refine((d) => d.viewportSheets === undefined || new Set(d.viewportSheets).size === d.viewportSheets.length),
    z.refine(
      (d) =>
        d.panelSheets === undefined ||
        new Set(d.panelSheets.map((p) => p.panelId.toLowerCase())).size === d.panelSheets.length,
    ),
    z.refine(
      (d) =>
        d.annotations === undefined ||
        (new Set(d.annotations.map((a) => a.id.toLowerCase())).size === d.annotations.length &&
          keynotesUnique(d.annotations)),
    ),
    z.refine((d) => d.customLayers === undefined || new Set(d.customLayers).size === d.customLayers.length),
  );
export type SheetSetData = z.infer<typeof sheetSetDataSchema>;

// EZD-3075b (spec "Sheets and export" changed by audit decision 2; AC-EZD-3075b-1): the sheet number in the new format
// for a number saved in the old one, or the number as it is when it is not an old number (a new number, a custom
// one). The old list: A0.0 Cover, A1.0 Existing, A2.0 Demo, A3.0 Proposed, A4.0 Elevations (A4.1 ... the cabinet
// schedule's continuation sheets), A5.0 Details, A6.0 RCP, A7.0 Tile layout, A8.0 Countertop plan, A9.0 Edge details,
// each with its floor or page after the point (A1.1); E1.0, E2.0 ..., P1.0 ..., M1.0 ... in whole steps; R1.0 Finish
// schedule + renders (R1.1 ... continued). The new numbers are vault/build/assumptions/EZD-3075a.md's: A-0, A-1, D-1,
// A-2, A-3, A-4, A-6, A-5, A-8, A-9 keeping the point (A2.1 → D-1.1), E-1, P-1, M-1 and R-1 (R1.1 → R-1.1).
const LEGACY_A: Readonly<Record<string, string>> = {
  '0': 'A-0',
  '1': 'A-1',
  '2': 'D-1',
  '3': 'A-2',
  '4': 'A-3',
  '5': 'A-4',
  '6': 'A-6',
  '7': 'A-5',
  '8': 'A-8',
  '9': 'A-9',
};
const LEGACY_NUMBER = /^([AEPMR])(\d+)\.(0|[1-9]\d*)$/;

export function newSheetNumber(number: string): string {
  const m = LEGACY_NUMBER.exec(number);
  if (m === null) return number;
  const [, letter, step, point] = m as unknown as [string, string, string, string];
  if (letter === 'A') {
    const base = step.length === 1 ? LEGACY_A[step] : undefined;
    if (base === undefined) return number;
    return point === '0' ? base : `${base}.${point}`;
  }
  if (!/^[1-9]\d*$/.test(step)) return number;
  if (letter === 'R') return point === '0' ? `R-${step}` : `R-${step}.${point}`;
  // E, P and M took whole steps (E2.0); no other old number of theirs was made.
  return point === '0' ? `${letter}-${step}` : number;
}

// A set saved with the old numbers, on the new ones: its viewports, changed-viewport sheets, notes (and the sheets
// callouts point to) and revision clouds move to the matching sheets. The set as it is when it holds no old number.
// A changed-viewport sheet named twice once renumbered (A1.0 and A-1) is kept once, and a keynote whose number is then
// taken on its sheet takes the sheet's next free number, so the set stays valid.
export function withNewSheetNumbers<T extends SheetSetData>(data: T): T {
  const has = (n: string) => newSheetNumber(n) !== n;
  const stale =
    (data.viewports ?? []).some((v) => has(v.sheet)) ||
    (data.viewportSheets ?? []).some(has) ||
    (data.annotations ?? []).some((a) => has(a.sheet) || (a.kind === 'callout' && has(a.target)));
  if (!stale) return data;
  const out: T = { ...data };
  if (data.viewports !== undefined)
    out.viewports = data.viewports.map((v) => (has(v.sheet) ? { ...v, sheet: newSheetNumber(v.sheet) } : v));
  if (data.viewportSheets !== undefined) out.viewportSheets = [...new Set(data.viewportSheets.map(newSheetNumber))];
  if (data.annotations !== undefined) {
    const moved = data.annotations.map((a) => {
      const sheet = newSheetNumber(a.sheet);
      if (a.kind === 'callout') return { ...a, sheet, target: newSheetNumber(a.target) };
      return sheet === a.sheet ? a : { ...a, sheet };
    });
    // Keynotes already on the new numbers keep theirs; a moved one whose number is taken takes the next free one.
    const taken = new Set<string>();
    const key = (sheet: string, n: number) => `${sheet}\u0000${n}`;
    data.annotations.forEach((a) => {
      if (a.kind === 'keynote' && !has(a.sheet)) taken.add(key(a.sheet, a.number));
    });
    out.annotations = moved.map((a, i) => {
      if (a.kind !== 'keynote' || !has(data.annotations![i]!.sheet)) return a;
      let n = a.number;
      while (taken.has(key(a.sheet, n)) && n < KEYNOTE_NUMBER_MAX) n++;
      taken.add(key(a.sheet, n));
      return n === a.number ? a : { ...a, number: n };
    });
  }
  return out;
}

