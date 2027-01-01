// EZD-703 (S13 Rail: Viewport "Add or edit a viewport; set scale per viewport", "Plans 1/4\", elevations 1/2\"
// default"; 09h Sheet set rules "Scales per viewport", plan doc numbering "A1.0 Existing, A2.0 Demo, A3.0 Proposed";
// phase-07 EZD-703 "Existing, Demo and Proposed views driven by object status"; 03b rule 3; AC-EZD-703-1): the
// viewport rules shared by the Sheets screen and the sheet renderer. No React, no DOM.
//
// A viewport is stored on its set's sheet_set object (packages/geometry schema/sheet-set.ts). A sheet whose viewports
// were never changed stores none and shows its default viewports below; the first change to a sheet writes that
// sheet's list and marks it changed (viewportSheets), so a removed default stays removed while a sheet that joins the
// set later (A6.0 when Reflected ceiling plan is ticked, a new floor's A1.1) gets its defaults
// (vault/build/assumptions/EZD-703.md).
import type {
  ObjectStatus,
  SheetSetData,
  SheetView,
  Viewport,
  ViewportKind,
  ViewportScale,
} from '@ezdraft/geometry';
import type { SheetArea, SheetKind } from '@ezdraft/geometry';
import {
  CUSTOM_SHEET,
  DEMOLITION_SHEET,
  ELECTRICAL_PLAN_SHEET,
  ELEVATIONS_SHEET,
  EXISTING_LAYOUT_SHEET,
  FLOOR_PLAN_SHEET,
  RCP_SHEET,
  electricalLayoutFloor,
  floorCopyOf,
  type SheetFloor,
} from './sheet-set';
import {
  CABINET_ELEVATIONS_SHEET,
  CABINET_PLAN_SHEET,
  TILE_SHEET,
  tileSheetFloor,
  tradeLayoutFloor,
  tradePlanSheet,
} from './trade-sheets';

// A viewport as the screen shows it: a default one has no id until the set is first changed.
export type SheetViewport = Omit<Viewport, 'id'> & { id: string | null };

// Inches on paper per foot of model.
const INCHES_PER_FOOT: Readonly<Record<Exclude<ViewportScale, 'nts'>, number>> = {
  '1/8': 1 / 8,
  '3/16': 3 / 16,
  '1/4': 1 / 4,
  '3/8': 3 / 8,
  '1/2': 1 / 2,
  '3/4': 3 / 4,
  '1': 1,
  '1-1/2': 3 / 2,
  '3': 3,
};

// Paper inches per model inch, or null for not to scale (the drawing is fitted to its area).
export function viewportScaleFactor(scale: ViewportScale): number | null {
  return scale === 'nts' ? null : INCHES_PER_FOOT[scale] / 12;
}

// The printed scale, as board S13Sheets writes it (`3/4" = 1'-0"`); NTS (09h "NTS details stamped \"NTS\"").
// English only, like everything printed on a permit sheet (S13 Decision 7).
export function viewportScaleLabel(scale: ViewportScale): string {
  if (scale === 'nts') return 'NTS';
  return `${scale.replace('-', ' ')}" = 1'-0"`;
}

// The title block and status bar scale of a sheet: its one scale, AS NOTED when its viewports differ, null with none.
export const MIXED_SCALE = 'AS NOTED';
export function sheetScaleLabel(viewports: readonly Pick<SheetViewport, 'scale'>[]): string | null {
  const scales = new Set(viewports.map((v) => v.scale));
  if (scales.size === 0) return null;
  if (scales.size > 1) return MIXED_SCALE;
  return viewportScaleLabel([...scales][0]!);
}

// 09h "Scales per viewport: 1/4\" = 1'-0\" plans, 1/2\" = 1'-0\" elevations". EZD-3095: a 3D line drawing is fitted
// to its area (ticket "scaled to fit the viewport area"), so it is not to scale.
export const DEFAULT_SCALE: Readonly<Record<ViewportKind, ViewportScale>> = { plan: '1/4', elevation: '1/2', '3d': 'nts' };

// Which stored statuses a view shows (09h numbering: A1.0 Existing, A2.0 Demo, A3.0 Proposed; AC-EZD-703-1 "A1.0
// shows existing only and A2.0 shows demo"; 09m row 4 "Existing wall set to Demo: Shown" in the Existing view):
// Existing is the house as it stands before work, so it takes what is marked Demo too and draws it as existing
// (viewDrawsAs), with no demo marks; Demo marks what is removed; Proposed is what stays plus what is built.
const VIEW_STATUSES: Readonly<Record<SheetView, readonly ObjectStatus[]>> = {
  existing: ['existing', 'demo'],
  demo: ['existing', 'demo'],
  proposed: ['existing', 'new'],
};

export function viewStatuses(view: SheetView): readonly ObjectStatus[] {
  return VIEW_STATUSES[view];
}

// The status an object of `status` is drawn in: the Existing view draws Demo objects as existing (solid, with poché).
export function viewDrawsAs(view: SheetView, status: ObjectStatus): ObjectStatus {
  return view === 'existing' && status === 'demo' ? 'existing' : status;
}

// An object with a status is shown when the view takes that status; one without (a floor) always is.
export function viewShows(view: SheetView, status: unknown): boolean {
  if (status === 'existing' || status === 'demo' || status === 'new')
    return VIEW_STATUSES[view].includes(status);
  return true;
}

// EZD-3076 (spec "Sheets and export" row A1; audit decision 2 "the original layout ... will be A-1"): the plan
// sheets whose plan viewports print through the EZD-3074 layer table (packages/geometry drawing/sheet-layers.ts):
// A-1 Existing layout and A-2 Floor plan, and their floor copies (A-1.1, A-2.1 ...). Null for any other sheet.
// EZD-3077 (spec row D1): and D-1 Demolition plan, on the layer table's demolition row.
export type PlanSheetKind = Extract<SheetKind, 'existing_layout' | 'floor_plan' | 'demolition'>;
const PLAN_SHEET_KINDS: Readonly<Record<string, PlanSheetKind>> = {
  [EXISTING_LAYOUT_SHEET]: 'existing_layout',
  [FLOOR_PLAN_SHEET]: 'floor_plan',
  [DEMOLITION_SHEET]: 'demolition',
};
export function planSheetKind(sheet: string | undefined): PlanSheetKind | null {
  if (sheet === undefined) return null;
  const base = floorCopyOf(sheet)?.base;
  return base === undefined ? null : (PLAN_SHEET_KINDS[base] ?? null);
}

// The default set's viewports (EZD-701 sheets): the plan sheets draw the lowest floor at 1/4"; A6.0's proposed plan
// draws as the reflected ceiling plan (EZD-708a, lazy/sheets/renderer.ts); E1.0's proposed plan draws as the
// electrical plan (EZD-708b, lazy/electrical-sheet), and each further floor's electrical layout sheet (E2.0 ..., Q-0763)
// has E1.0's defaults on its own floor; A4.0 holds one elevation
// viewport at 1/2" that draws the floor's elevations (EZD-707, lib/sheets/elevation-sheet.ts).
// EZD-3075a (ticket: "until then A-1 draws today's Existing view, A-2 today's Proposed view and D-1 today's Demo
// view"): A-1 Existing layout, A-2 Floor plan, D-1 Demolition plan, A-3 Elevations, A-6 RCP, E-1, P-1, M-1 and A-5
// Tile layout. K-1, K-2 and X-1 have no default viewport until EZD-3080 to EZD-3082 give them their drawings.
// EZD-3080: K-1 draws the proposed plan as the cabinet plan (lazy/cabinet-sheet).
// EZD-3081: K-2 holds one elevation viewport at 1/2" that draws the cabinet elevations (lazy/cabinet-sheet).
// EZD-3082: X-1 draws the plan with the set's saved layer combination (lazy/custom-sheet); the view it names is not
// used, every status is drawn as the Plan draws it.
const DEFAULTS: Readonly<Record<string, readonly { kind: ViewportKind; view: SheetView }[]>> = {
  [EXISTING_LAYOUT_SHEET]: [{ kind: 'plan', view: 'existing' }],
  [FLOOR_PLAN_SHEET]: [{ kind: 'plan', view: 'proposed' }],
  [DEMOLITION_SHEET]: [{ kind: 'plan', view: 'demo' }],
  [ELEVATIONS_SHEET]: [{ kind: 'elevation', view: 'proposed' }],
  [RCP_SHEET]: [{ kind: 'plan', view: 'proposed' }],
  [ELECTRICAL_PLAN_SHEET]: [{ kind: 'plan', view: 'proposed' }],
  // EZD-738 (Q-0763): P-1 and M-1 draw the proposed plan as the plumbing and mechanical layouts, and A-5 the
  // proposed plan with the floor tile cuts; each further floor's copy has the same on its own floor.
  [tradePlanSheet('plumbing')]: [{ kind: 'plan', view: 'proposed' }],
  [tradePlanSheet('mechanical')]: [{ kind: 'plan', view: 'proposed' }],
  [TILE_SHEET]: [{ kind: 'plan', view: 'proposed' }],
  [CABINET_PLAN_SHEET]: [{ kind: 'plan', view: 'proposed' }],
  [CABINET_ELEVATIONS_SHEET]: [{ kind: 'elevation', view: 'proposed' }],
  [CUSTOM_SHEET]: [{ kind: 'plan', view: 'proposed' }],
};

// A floor copy (A1.1) has its plan sheet's defaults on its own floor (Q-0509); the lowest floor's sheets name none.
export function defaultViewports(sheet: string, floors: readonly SheetFloor[] = []): SheetViewport[] {
  let base: string;
  let floor: number;
  // EZD-708b (Q-0763): E2.0 ... are the further floors' electrical layouts when the model has them; the panel sheet
  // after the last layout has no default viewport.
  const layout = electricalLayoutFloor(sheet, floors.length);
  // EZD-738: the plumbing and mechanical layouts (P1.0, P2.0 ... before the riser sheet) and the tile sheets (A7.x).
  const trade = tradeLayoutFloor(sheet, floors.length);
  const tile = tileSheetFloor(sheet);
  if (layout !== null) {
    base = ELECTRICAL_PLAN_SHEET;
    floor = layout;
  } else if (trade !== null) {
    base = tradePlanSheet(trade.trade);
    floor = trade.floor;
  } else if (tile !== null) {
    base = TILE_SHEET;
    floor = tile;
  } else {
    const copy = floorCopyOf(sheet);
    base = copy?.base ?? sheet;
    floor = copy?.floor ?? 0;
  }
  const level = floor === 0 ? null : (floors[floor]?.id ?? null);
  return (DEFAULTS[base] ?? []).map(({ kind, view }) => ({
    id: null,
    sheet,
    kind,
    level,
    view,
    scale: DEFAULT_SCALE[kind],
  }));
}

type StoredViewports = Pick<SheetSetData, 'viewports' | 'viewportSheets'>;

// Whether a sheet's viewports are the stored ones.
function changedSheet(data: StoredViewports | null, sheet: string): boolean {
  if (data === null) return false;
  return (data.viewportSheets ?? []).includes(sheet) || (data.viewports ?? []).some((v) => v.sheet === sheet);
}

export function sheetViewports(
  data: StoredViewports | null,
  sheet: string,
  floors: readonly SheetFloor[] = [],
): SheetViewport[] {
  if (!changedSheet(data, sheet)) return defaultViewports(sheet, floors);
  return (data?.viewports ?? []).filter((v) => v.sheet === sheet).map((v) => ({ ...v }));
}

// The set's viewports, sheet by sheet in set order.
export function setViewports(
  data: StoredViewports | null,
  sheets: readonly string[],
  floors: readonly SheetFloor[] = [],
): SheetViewport[] {
  return sheets.flatMap((s) => sheetViewports(data, s, floors));
}

// Whether a sheet draws any of the model (a plan viewport).
export function sheetDrawsPlan(viewports: readonly Pick<SheetViewport, 'kind'>[]): boolean {
  return viewports.some((v) => v.kind === 'plan');
}

// EZD-707: whether a sheet draws any of the model (a plan or an elevation viewport).
export function sheetDrawsModel(viewports: readonly Pick<SheetViewport, 'kind'>[]): boolean {
  return viewports.some((v) => v.kind === 'plan' || v.kind === 'elevation');
}

// EZD-707 (R24 "any other wall is added with Add elevation"; AC-EZD-707-3): the change Add elevation makes on a
// sheet: the wall joins the sheet's first elevation viewport, or a new elevation viewport (Proposed, 1/2") on the
// floor when the sheet has none. Null when that viewport already holds the wall.
export function addElevationChange(
  viewports: readonly Pick<SheetViewport, 'kind' | 'walls'>[],
  sheet: string,
  wallId: string,
  level: string | null = null,
): ViewportChange | null {
  const index = viewports.findIndex((v) => v.kind === 'elevation');
  if (index < 0)
    return {
      kind: 'add',
      viewport: { sheet, kind: 'elevation', level, view: 'proposed', scale: DEFAULT_SCALE.elevation, walls: [wallId] },
    };
  const walls = viewports[index]!.walls ?? [];
  if (walls.some((w) => w.toLowerCase() === wallId.toLowerCase())) return null;
  return { kind: 'update', index, patch: { walls: [...walls, wallId] } };
}

// A sheet's viewports share its drawing area in equal columns, left to right in list order.
export function viewportAreas(area: SheetArea, count: number): SheetArea[] {
  if (count <= 0) return [];
  const w = area.width / count;
  return Array.from({ length: count }, (_, i) => ({ x: area.x + i * w, y: area.y, width: w, height: area.height }));
}

// The new viewport the tool adds: a plan of the lowest floor in Proposed at 1/4".
export function newViewport(sheet: string): Omit<Viewport, 'id'> {
  return { sheet, kind: 'plan', level: null, view: 'proposed', scale: DEFAULT_SCALE.plan };
}

// EZD-3095 (AC-EZD-3095-2): the 3D line drawing Place adds: the saved view's drawing of the lowest floor, fitted (NTS).
// Its view stays Proposed; the drawing leaves demo items out, as the 3D view does (vault/build/assumptions/EZD-3095.md).
export function new3dViewport(sheet: string, savedView: string, level: string | null = null): Omit<Viewport, 'id'> {
  return { sheet, kind: '3d', level, view: 'proposed', scale: DEFAULT_SCALE['3d'], savedView };
}

export type ViewportChange =
  | { kind: 'add'; viewport: Omit<Viewport, 'id'> }
  | {
      kind: 'update';
      index: number;
      patch: Partial<Pick<Viewport, 'kind' | 'level' | 'view' | 'scale' | 'walls' | 'savedView'>>;
    }
  | { kind: 'remove'; index: number };

// The set's stored viewport fields after one change to `sheet`'s viewports (index is within that sheet's list). The
// sheet's defaults are written out first, each with a new id, and the sheet is marked changed; other sheets keep
// what they had. Null when the index is not on the sheet.
export function changeViewports(
  data: StoredViewports | null,
  sheet: string,
  change: ViewportChange,
  newId: () => string,
  floors: readonly SheetFloor[] = [],
): { viewports: Viewport[]; viewportSheets: string[] } | null {
  let mine: Viewport[] = sheetViewports(data, sheet, floors).map((v) => ({ ...v, id: v.id ?? newId() }));
  if (change.kind === 'add') mine = [...mine, { ...change.viewport, sheet, id: newId() }];
  else {
    const old = mine[change.index];
    if (old === undefined) return null;
    if (change.kind === 'remove') mine = mine.filter((_, i) => i !== change.index);
    else {
      const next = { ...old, ...change.patch };
      // A kind change takes that kind's default scale unless the same change sets a scale.
      if (change.patch.kind !== undefined && change.patch.kind !== old.kind && change.patch.scale === undefined)
        next.scale = DEFAULT_SCALE[change.patch.kind];
      // EZD-3095: only a 3D line drawing names a saved view; one changed to a plan or elevation drops it.
      if (next.kind !== '3d') delete next.savedView;
      if (next.kind === '3d' && next.savedView === undefined) return null;
      mine = mine.map((v, i) => (i === change.index ? next : v));
    }
  }
  const others = (data?.viewports ?? []).filter((v) => v.sheet !== sheet);
  const sheets = data?.viewportSheets ?? [];
  return {
    viewports: [...others, ...mine],
    viewportSheets: sheets.includes(sheet) ? [...sheets] : [...sheets, sheet],
  };
}
