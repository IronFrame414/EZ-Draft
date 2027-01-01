// EZD-702b (11 rule 3 "sheet SVG building ... run in Web Workers"; R7 one drawing list feeds the sheet): the sheet
// worker's job. The open sheet's floor, from the stored objects, as SVG in paper inches (`sheetSvg`).
// EZD-703 (phase-07 EZD-703 "Existing, Demo and Proposed views driven by object status"; S13 Rail: Viewport; 09h
// "details true scale or NTS"; AC-EZD-703-1): one job is one viewport. `view` keeps only the objects of the statuses
// it shows (lib/sheets/viewport.ts; the Existing view takes Demo objects and draws them as existing, 09m row 4), before the drawing list is built, so rooms, dimensions and flagged items follow
// their own object's status; no view draws every status. A null scale is not to scale: the drawing is fitted to the
// area.
// EZD-705 (S13 Validation "Every sheet gets a scale bar and a printed check dimension"; 09h "NTS details stamped
// \"NTS\""; AC-EZD-705-1): a viewport that draws anything keeps a strip at the bottom of its area for its print marks
// (packages/geometry drawing/print-marks.ts): a scale bar and a check dimension at its scale, or NTS. The drawing is
// centred in the area above the strip.
// EZD-707 (R24; AC-EZD-707-1, -2, -3): an elevation viewport (`elevation` set) draws its floor's elevations
// (packages/geometry elevations/wall-elevation.ts) and then its added walls, each in its own cell of the area
// (lib/sheets/elevation-sheet.ts) with its own print marks, in the viewport's view.
// EZD-708a (S05 Purpose "produce the reflected ceiling plan (RCP) for the permit set (sheet A6.0)"; Q-0780 "Supply
// diffusers, returns and exhaust fans on the RCP ... print on A6.0 when placed, and nothing requires them";
// AC-EZD-708a-1, -3): a plan viewport on the RCP sheet (`rcp` set) draws the RCP the Ceiling surface shows
// (editor/ceiling/rcp-list.ts). That drawing code is editor code, so it is the lazy module lazy/rcp-sheet, loaded by
// import() the first time an RCP viewport is drawn (EZD-020 import boundaries; 11 rule 7): `runSheetJob` sends an
// `rcp` input there and every other input to `sheetJob`. Its fixture schedule is a table job of its own (`fixtures`,
// lib/sheets/fixture-schedule-table.ts).
// EZD-708b (Q-0763 "E1.0 is the layout with devices and symbols"; AC-EZD-708b-1): a plan viewport on an electrical
// sheet (`electrical` set) draws the electrical plan with the circuit tags and home runs (lazy/electrical-sheet, loaded
// by import() from `runSheetJob` as the RCP is), and the sheet's EC verification note is a job of its own (`ecNote`,
// lib/sheets/electrical-kinds.ts).
// EZD-708c (AC-EZD-708c-1): the panel sheet's schedules and load calcs, as Add to E2.0 placed them, are a job of
// their own (`panelSheet`, lib/sheets/panel-sheet-table.ts).
// EZD-720 (AC-EZD-720-1): the client set's countertop sheets (A8.0 Countertop plan with the top schedule, A9.0 Edge
// details) are a job of their own (`countertops`, lib/sheets/countertop-sheet.ts), from the model's pieces.
// EZD-738 (AC-EZD-738-1, -2): a plan viewport on a plumbing layout sheet (`plumbing` set) draws the plumbing layout
// through its lazy module (lazy/plumbing-sheet), loaded by import() from `runSheetJob` as the RCP is; the riser
// sheet's diagram and d.f.u. table (`riser`) is a job of its own (lib/sheets/trade-tables.ts); a tile sheet's tiled
// wall elevations (`tileWalls`) are drawn by lazy/tile-sheet. EZD-3091 removed the mechanical layout and the
// equipment schedule jobs with their sheets (spec "Out of scope": mechanical sheets).
// EZD-810 (AC-EZD-810-1): the details placed on a details sheet (A5.0, A5.1 ...) are a job of their own (`details`).
// EZD-3076 (spec "Sheets and export" row A1; audit decision 2; AC-EZD-3076-1 to -4): a plan viewport on A-1 Existing
// layout or A-2 Floor plan (`sheet` names it; lib/sheets/viewport.ts planSheetKind) draws the working plan's hosted
// cabinets (cabinet-plan.ts: wall cabinets dashed, tall and appliance with an X) and prints through the EZD-3074 layer
// table (sheet-layers.ts): A-1 leaves out every New object and draws Existing and Demo objects as existing, A-2 leaves
// out the demo layer and hatches New walls (newWallHatch). The PDF export calls the same viewportDrawingList.
// EZD-3077 (spec row D1 "Demolition plan: existing walls, demo items, openings; printed dark: demo items, dashed and
// tagged"; AC-EZD-3077-1 to -3): a plan viewport on D-1 always draws the Demo view through the layer table's
// demolition row: existing walls and openings in the gray pen, every Demo wall, opening and cabinet dark on the demo
// layer (dashed, sheet-svg.ts sheetDash) with a DEMO tag (demo-tags.ts); nothing New, no dimensions or devices.
// EZD-1119 (AC-EZD-1119-1): R1.0 and its continuations are a job of their own (`finishRenders`): the finish schedule
// table and the renders with their captions (lib/sheets/renders-sheet.ts), each render an <image> of its signed link.
// EZD-3083 (spec "Flattened plan sheets" "Each catalog item draws the symbol defined for that sheet"; AC-EZD-3083-1 to
// -3): a plan viewport's input may carry `planSymbols`, the plan symbols of the catalog items the model links; on A-1,
// A-2 and D-1 (and on E-1 and P-1, lazy/electrical-sheet, lazy/plumbing-sheet) each linked appliance and cabinet box
// draws the symbol its catalog item gives that sheet (lib/sheets/catalog-symbols.ts); without one, the layer table.
import { finishRendersSheetFor, type SheetRender } from '../lib/sheets/renders-sheet';
import type { FinishScheduleRow } from '../lib/sheets/finish-schedule';
import { countertopSheetFor, type CountertopSheetNames, type CountertopSheetPiece } from '../lib/sheets/countertop-sheet';
import { riserSheetFor } from '../lib/sheets/trade-tables';
import type { SheetFloor } from '../lib/sheets/sheet-set';
import {
  fitPlanScale,
  planSheetKind,
  viewDrawsAs,
  viewShows,
  viewportScaleFactor,
  type PlanSheetKind,
} from '../lib/sheets/viewport';
import { catalogNames, fixtureTableFor } from '../lib/sheets/fixture-schedule-table';
import { isSheetRcpChecks, type SheetRcpChecks } from '../lib/sheets/rcp-checks';
import { sheetGeneralNotesFor } from '../lib/sheets/electrical-kinds';
import { panelSheetTables } from '../lib/sheets/panel-sheet-table';
import type { FixtureScheduleRow } from '../lib/sheets/fixture-schedule-rows';
import { elevationCells } from '../lib/sheets/elevation-sheet';
import { detailSheetParts } from '../lib/sheets/detail-sheet';
import { catalogSymbolDrawing, withoutReplaced, type SheetPlanSymbols } from '../lib/sheets/catalog-symbols';
import { scheduleTableFor } from '../lib/sheets/cabinet-schedule-table';
import type { CabinetScheduleRow } from '../lib/cabinets/cabinet-schedule';
import {
  MODEL_LAYERS,
  SHEET_SIZES,
  SHEET_VIEWS,
  buildDrawingList,
  cabinetPlanItems,
  demoTags,
  newWallHatch,
  sheetLayerDrawing,
  SHEET_ANNOTATION_SCALE,
  valvePlanItems,
  drawingListBounds,
  escapeXml,
  panelSheetEntrySchema,
  parseStoredObject,
  printMarks,
  printMarksSvg,
  sheetSvg,
  sheetImageSvg,
  splitPrintMarkBand,
  type DrawingList,
  type ModelLayer,
  type ModelObject,
  type PanelSheetEntry,
  type SheetArea,
  type SheetSize,
  type SheetView,
  type SheetSvg,
  type StoredObject,
  type ElevationFace,
  type ViewportScale,
} from '@ezdraft/geometry';
import {
  elevationDrawingList,
  elevationFrame,
  elevationSubjects,
  type Frame as ElevationFrame,
} from '@ezdraft/geometry/elevations';
import { detailCalloutElevationItems, detailCalloutPlanItems } from '@ezdraft/geometry/detail';
import * as z from 'zod/mini';

export const SHEET_JOB = 'sheet-svg';

// The dimension and room label text size on a sheet: 09h "minimum 3/32\" on 24x36; labels and dims one size up from
// notes", so notes at 3/32" and labels and dims at 1/8" = 9 pt (vault/build/assumptions.md EZD-702b).
export const SHEET_LABEL_PT = 9;

export type SheetJobInput = {
  objects: StoredObject[];
  level: string;
  // Paper inches per model inch; null fits the drawing to the area (NTS).
  scale: number | null;
  // EZD-3089: a plan viewport at its default scale: drawn at the largest of PLAN_FIT_SCALES at which its drawing fits
  // the area (lib/sheets/viewport.ts fitPlanScale), `scale` unused; the job answers the scale it took.
  fit?: boolean;
  area: SheetArea;
  // The statuses shown; absent draws every status.
  view?: SheetView;
  // EZD-3076: the sheet number of a plan viewport; A-1 and A-2 (and their floor copies) print through the layer table.
  sheet?: string;
  // EZD-707: an elevation viewport, with the walls added to it; absent for a plan.
  elevation?: { walls: string[] };
  // EZD-708a: a plan viewport on the RCP sheet draws the reflected ceiling plan.
  rcp?: boolean;
  // EZD-2181: the ceiling checks it colours by, from the project's Defaults; absent, the default checks.
  rcpChecks?: SheetRcpChecks;
  // EZD-708b: a plan viewport on an electrical sheet draws the electrical plan.
  electrical?: boolean;
  // EZD-738: a plan viewport on a plumbing layout sheet draws the plumbing layout.
  plumbing?: boolean;
  // EZD-3080: a plan viewport on K-1 draws the cabinet plan with its codes (lazy/cabinet-sheet).
  // EZD-3081: with `elevation` set, K-2's viewport draws the cabinet elevations (lazy/cabinet-sheet).
  cabinet?: boolean;
  // EZD-3082: a plan viewport on X-1 draws the plan with `customLayers` only, all dark (lazy/custom-sheet); the layers
  // are the set's saved combination (sheet-layers.ts customSheetLayers).
  custom?: boolean;
  customLayers?: ModelLayer[];
  // EZD-718: objects removed since the last sent revision, as stored there; a plan viewport marks where each was
  // (sheet-svg `removed`) so the Sheets screen can cloud it.
  removed?: StoredObject[];
  // EZD-3083: the plan symbols of the catalog items the model links, by catalog item id; absent, none.
  planSymbols?: SheetPlanSymbols;
};

// EZD-738: the riser sheet's diagram and d.f.u. table, from the model and its floors.
export type SheetTradeTableJobInput = {
  riser: { sheet: string; size: SheetSize; objects: StoredObject[]; floors: SheetFloor[] };
};

// EZD-738: a tile sheet's tiled wall elevations of its floor (lazy/tile-sheet).
export type SheetTileWallsJobInput = {
  tileWalls: { sheet: string; size: SheetSize; level: string; objects: StoredObject[] };
};

// EZD-708b: the EC verification note of an electrical sheet. EZD-3085: `stacked` when a plan viewport of the sheet
// moved a symbol, so the block also carries the stacked-symbols note (on any sheet).
export type SheetEcNoteJobInput = {
  ecNote: { sheet: string; size: SheetSize; stacked?: boolean };
};

// EZD-3085: a plan viewport's sheet SVG, marked `stackedSymbols` when its drawing moved a symbol, so the sheet prints
// the stacked-symbols note once.
// EZD-3089: `scale` is the scale a fitted plan viewport (`fit`) was drawn at.
export type SheetJobSvg = SheetSvg & { stackedSymbols?: true; scale?: ViewportScale };

// EZD-708c: the panel schedules and load calcs Add to E2.0 placed (the permit set's `panelSheets`), drawn on the panel
// sheet, the sheet after the last electrical layout sheet of a model with `floorCount` floors.
export type SheetPanelJobInput = {
  panelSheet: { sheet: string; size: SheetSize; floorCount: number; entries: PanelSheetEntry[] };
};

// EZD-708a: the fixture schedule table of an RCP sheet (A6.0 or a floor copy), from its floor's schedule rows.
export type SheetFixturesJobInput = {
  fixtures: {
    sheet: string;
    size: SheetSize;
    rows: FixtureScheduleRow[];
    // EZD-2181: the names of the catalog items the rows link, by id (the CATALOG column prints the item).
    catalog?: Record<string, string>;
  };
};

// EZD-707: the cabinet schedule table of one schedule sheet (A4.0 or a continuation), from the schedule rows.
export type SheetTableJobInput = {
  table: { sheet: string; size: SheetSize; rows: CabinetScheduleRow[] };
};

// EZD-1119: R1.0 or a continuation: the finish schedule rows and the printed renders, each with its signed link.
export type SheetFinishRendersJobInput = {
  finishRenders: {
    sheet: string;
    size: SheetSize;
    rows: FinishScheduleRow[];
    renders: (SheetRender & { url: string | null })[];
  };
};

// EZD-720: a countertop sheet (A8.0 or A9.0) of the client set, from the model's stored pieces and the names it prints.
export type SheetCountertopsJobInput = {
  countertops: { sheet: string; size: SheetSize; pieces: StoredObject[]; names: CountertopSheetNames };
};

// EZD-810 (AC-EZD-810-1): the details placed on a sheet (A5.0 and its continuations), as stored objects; each draws at
// its stored spot with its title bubble (lib/sheets/detail-sheet.ts).
export type SheetDetailsJobInput = {
  details: { sheet: string; size: SheetSize; details: StoredObject[] };
};

// An NTS drawing fills this share of its area, so it never touches the area's edge.
export const NTS_FILL = 0.9;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function readInput(input: unknown): SheetJobInput {
  if (typeof input !== 'object' || input === null) throw new Error('sheet_input');
  const i = input as Partial<SheetJobInput>;
  const a = i.area as Partial<SheetArea> | undefined;
  if (
    !Array.isArray(i.objects) ||
    typeof i.level !== 'string' ||
    !(i.scale === null || (finite(i.scale) && i.scale > 0)) ||
    (i.view !== undefined && !(SHEET_VIEWS as readonly unknown[]).includes(i.view)) ||
    (i.sheet !== undefined && typeof i.sheet !== 'string') ||
    (i.rcp !== undefined && typeof i.rcp !== 'boolean') ||
    (i.fit !== undefined && typeof i.fit !== 'boolean') ||
    (i.rcpChecks !== undefined && !isSheetRcpChecks(i.rcpChecks)) ||
    (i.removed !== undefined && !Array.isArray(i.removed)) ||
    (i.electrical !== undefined && typeof i.electrical !== 'boolean') ||
    (i.plumbing !== undefined && typeof i.plumbing !== 'boolean') ||
    (i.cabinet !== undefined && typeof i.cabinet !== 'boolean') ||
    (i.custom !== undefined && typeof i.custom !== 'boolean') ||
    (i.customLayers !== undefined &&
      (!Array.isArray(i.customLayers) ||
        !i.customLayers.every((l) => (MODEL_LAYERS as readonly unknown[]).includes(l)))) ||
    (i.planSymbols !== undefined && (typeof i.planSymbols !== 'object' || i.planSymbols === null)) ||
    (i.elevation !== undefined &&
      (typeof i.elevation !== 'object' ||
        i.elevation === null ||
        !Array.isArray(i.elevation.walls) ||
        !i.elevation.walls.every((w) => typeof w === 'string'))) ||
    a === undefined ||
    !finite(a.x) ||
    !finite(a.y) ||
    !finite(a.width) ||
    !finite(a.height)
  )
    throw new Error('sheet_input');
  return i as SheetJobInput;
}

// EZD-715: the drawing list of one viewport (its floor, its view), shared with the PDF export job so the PDF draws
// exactly what the sheet preview draws (R7). EZD-3076: `sheet` is the plan sheet it prints on (planSheetKind), absent
// for a drawing that is not on A-1 or A-2 (DXF, the Scope PDF, the other sheets). EZD-3083: `planSymbols` are the
// linked catalog items' plan symbols, read on A-1, A-2 and D-1 only.
export function viewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  view?: SheetView,
  sheet?: PlanSheetKind | null,
  planSymbols?: SheetPlanSymbols,
): DrawingList {
  // EZD-3076 (ticket "A-1 ... every Existing and Demo object drawn as existing ... nothing New"; "A-2 ... Demo objects
  // left out"): on A-1 and A-2 the sheet, not the viewport's view, sets what is shown: A-1 the Existing view without
  // New objects, A-2 the Proposed view, whatever view the viewport was set to.
  const viewed = viewObjects(
    objects,
    sheet === 'existing_layout'
      ? 'existing'
      : sheet === 'floor_plan'
        ? 'proposed'
        : sheet === 'demolition'
          ? 'demo'
          : view,
  );
  const shown =
    sheet === 'existing_layout' ? viewed.filter((o) => (o.data as { status?: unknown }).status !== 'new') : viewed;
  const catalog = sheet == null ? null : catalogSymbolDrawing(shown, level, sheet, planSymbols, SHEET_LABEL_PT);
  const list = buildDrawingList(
    { objects: catalog === null ? shown : withoutReplaced(shown, catalog) },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    // EZD-811: the floor's detail callouts print with the plan, each reading its detail's number and sheet.
    {
      // EZD-662: and its valves.
      extraItems: (onFloor) => [
        ...detailCalloutPlanItems(
          onFloor,
          (id) => shown.find((o) => o.type === 'detail' && o.id.toLowerCase() === id.toLowerCase())?.data,
          SHEET_ANNOTATION_SCALE,
        ),
        ...valvePlanItems(onFloor, SHEET_ANNOTATION_SCALE),
        // EZD-3076 (spec row A1 "all cabinets"): the hosted cabinets as the working plan draws them (EZD-3039).
        ...(sheet == null ? [] : cabinetPlanItems(onFloor, level, shown)),
      ],
    },
  );
  if (sheet == null || catalog === null) return list;
  const filtered = sheetLayerDrawing(list, sheet, objects);
  const printed = catalog.items.length === 0 ? filtered : { ...filtered, items: [...filtered.items, ...catalog.items] };
  if (sheet === 'demolition') return demoTags(printed, SHEET_ANNOTATION_SCALE);
  return sheet === 'floor_plan' ? newWallHatch(printed, objects) : printed;
}

// The stored objects a view shows, parsed; what is marked Demo is drawn as existing in the Existing view.
export function viewObjects(objects: readonly StoredObject[], view?: SheetView): ModelObject[] {
  const parsed: ModelObject[] = [];
  for (const stored of objects) {
    const r = parseStoredObject(stored);
    if (!r.ok) continue;
    const status = (r.object.data as { status?: unknown }).status;
    if (view !== undefined && !viewShows(view, status)) continue;
    // 09m row 4: the Existing view shows what is marked Demo as it stands today, drawn as existing.
    if (view === 'existing' && status === 'demo')
      parsed.push({ ...r.object, data: { ...r.object.data, status: viewDrawsAs(view, status) } } as ModelObject);
    else parsed.push(r.object);
  }
  return parsed;
}

// EZD-707: an elevation viewport's elevations, one drawing list per cell of its area, in sheet order (shared with
// the PDF export job, R7). The title prints one size up from notes, as labels do (09h).
// EZD-2035 (AC-EZD-2035-1, -3): a wall elevation also draws the section callouts cut from its face, each reading its
// detail's number and sheet, sized for the viewport's scale (1/2" = 1'-0" when none is given); `face` and `frame`
// say which face it is and how its x turns back into a distance along the wall (the Sheets screen's section line).
export function elevationViewportLists(
  objects: readonly StoredObject[],
  level: string,
  view: SheetView | undefined,
  walls: readonly string[],
  area: SheetArea,
  scale?: number | null,
): { list: DrawingList; area: SheetArea; face: ElevationFace | null; frame: ElevationFrame | null }[] {
  const shown = viewObjects(objects, view);
  const subjects = elevationSubjects(shown, level, walls);
  const cells = elevationCells(area, subjects.length);
  const paper = scale ?? ELEVATION_DEFAULT_SCALE;
  const annotation = { paperPtPerIn: 72, modelInPerPt: 1 / (72 * paper) };
  const detailData = (id: string) =>
    shown.find((o) => o.type === 'detail' && o.id.toLowerCase() === id.toLowerCase())?.data;
  return subjects.map((subject, i) => {
    const list = elevationDrawingList(subject, shown, { level, titlePt: SHEET_LABEL_PT });
    const frame = elevationFrame(subject, shown, level);
    const face = subject.wallId === null || subject.side === null ? null : { wallId: subject.wallId, side: subject.side };
    if (face === null || frame === null) return { list, area: cells[i]!, face: null, frame: null };
    const callouts = detailCalloutElevationItems(shown, face, (s) => frame.offset + frame.along * s, detailData, annotation);
    return { list: { ...list, items: [...list.items, ...callouts] }, area: cells[i]!, face, frame };
  });
}

// EZD-2035: 1/2" = 1'-0" (09h elevations), in paper inches per model inch.
const ELEVATION_DEFAULT_SCALE = 0.5 / 12;

/**
 * EZD-2035: an elevation's markup inside a group naming its wall face, its floor and how a sheet point maps back to it: paper
 * x = cx + (x - mx) * k and paper y = cy - (y - my) * k (sheetSvg's centring), x = offset + along * s.
 * `data-elevation-map` is "cx cy mx my k offset along".
 */
export function elevationGroup(
  list: DrawingList,
  scale: number | null,
  area: SheetArea,
  face: ElevationFace,
  frame: ElevationFrame,
  level: string,
  markup: string,
): string {
  const { drawing } = splitPrintMarkBand(area);
  const b = drawingListBounds(list);
  if (b === null || markup === '') return markup;
  const k = scale ?? ntsScale(list, drawing);
  const map = [
    drawing.x + drawing.width / 2,
    drawing.y + drawing.height / 2,
    (b.minX + b.maxX) / 2,
    (b.minY + b.maxY) / 2,
    k,
    frame.offset,
    frame.along,
  ].join(' ');
  return `<g data-elevation-wall="${escapeXml(face.wallId)}" data-elevation-side="${face.side}" data-elevation-level="${escapeXml(level)}" data-elevation-map="${map}">${markup}</g>`;
}

// EZD-718: the items of the removed objects in a viewport, drawn as they were among today's objects (so a wall that
// is gone is drawn with the joins it had); empty when none was removed.
export function removedDrawingList(
  objects: readonly StoredObject[],
  removed: readonly StoredObject[],
  level: string,
  view?: SheetView,
  sheet?: PlanSheetKind | null,
  planSymbols?: SheetPlanSymbols,
): DrawingList | undefined {
  if (removed.length === 0) return undefined;
  const ids = new Set(removed.map((o) => o.id.toLowerCase()));
  const list = viewportDrawingList([...objects, ...removed], level, view, sheet, planSymbols);
  return { ...list, items: list.items.filter((i) => ids.has(i.objectId.toLowerCase())) };
}

// One drawing in its area, above its print marks. EZD-3089: with `fit`, at the largest standard plan scale at which it
// fits the area above its print marks (NTS, fitted, when none does), and the scale taken is answered.
export function drawInArea(
  list: DrawingList,
  given: number | null,
  area: SheetArea,
  removed?: DrawingList,
  fit?: boolean,
): SheetJobSvg {
  const { drawing } = splitPrintMarkBand(area);
  const fitted = fit === true ? fittedPlanScale(list, area) : undefined;
  const scale = fitted === undefined ? given : viewportScaleFactor(fitted);
  const taken = fitted === undefined ? {} : { scale: fitted };
  const svg = sheetSvg(list, {
    scale: scale ?? ntsScale(list, drawing),
    area: drawing,
    ...(removed === undefined ? {} : { removed }),
  });
  const stacked = (list.stackedSymbols?.length ?? 0) > 0 ? ({ stackedSymbols: true } as const) : {};
  if (svg.markup === '') return { ...svg, ...stacked, ...taken };
  return { ...svg, markup: svg.markup + printMarksSvg(printMarks(scale, area)), ...stacked, ...taken };
}

// EZD-3089: the default scale of a plan viewport whose drawing is `list` in `area` (the viewport's column, print marks
// included): the largest standard scale at which the drawing's extent fits the part above the print marks. Shared with
// the PDF export (server/jobs/pdf-export/set-pages.ts), so the preview and the PDF take the same scale.
export function fittedPlanScale(list: DrawingList, area: SheetArea): ViewportScale {
  const b = drawingListBounds(list);
  const extent = b === null ? null : { width: b.maxX - b.minX, height: b.maxY - b.minY };
  return fitPlanScale(extent, splitPrintMarkBand(area).drawing);
}

function fixturesJob(input: SheetFixturesJobInput['fixtures']): SheetSvg {
  if (typeof input.sheet !== 'string' || !Array.isArray(input.rows) || !SHEET_SIZES.includes(input.size))
    throw new Error('sheet_input');
  if (input.catalog !== undefined && (typeof input.catalog !== 'object' || input.catalog === null))
    throw new Error('sheet_input');
  const t = fixtureTableFor(input.sheet, input.size, input.rows, catalogNames(input.catalog));
  if (t === null) return { markup: '', shown: [] };
  return { markup: sheetSvg(t.list, { scale: 1, area: t.area }).markup, shown: [] };
}

function ecNoteJob(input: SheetEcNoteJobInput['ecNote']): SheetSvg {
  if (typeof input.sheet !== 'string' || !SHEET_SIZES.includes(input.size)) throw new Error('sheet_input');
  if (input.stacked !== undefined && typeof input.stacked !== 'boolean') throw new Error('sheet_input');
  const lines = sheetGeneralNotesFor(input.sheet, input.size, input.stacked === true) ?? [];
  return { markup: lines.map((l) => sheetSvg(l.list, { scale: 1, area: l.area }).markup).join(''), shown: [] };
}

function panelSheetJob(input: SheetPanelJobInput['panelSheet']): SheetSvg {
  const entries = z.array(panelSheetEntrySchema).safeParse(input.entries);
  if (
    typeof input.sheet !== 'string' ||
    !SHEET_SIZES.includes(input.size) ||
    !(Number.isInteger(input.floorCount) && input.floorCount >= 0) ||
    !entries.success
  )
    throw new Error('sheet_input');
  const tables = panelSheetTables(input.sheet, input.size, input.floorCount, entries.data) ?? [];
  return { markup: tables.map((t) => sheetSvg(t.list, { scale: 1, area: t.area }).markup).join(''), shown: [] };
}

function tableJob(input: SheetTableJobInput['table']): SheetSvg {
  if (typeof input.sheet !== 'string' || !Array.isArray(input.rows) || !SHEET_SIZES.includes(input.size))
    throw new Error('sheet_input');
  const t = scheduleTableFor(input.sheet, input.size, input.rows);
  if (t === null) return { markup: '', shown: [] };
  // Paper inches at scale 1, in the table's own rectangle; the table names no model object.
  return { markup: sheetSvg(t.list, { scale: 1, area: t.area }).markup, shown: [] };
}

const namesOk = (n: unknown): n is CountertopSheetNames => {
  const v = n as Partial<CountertopSheetNames> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    Array.isArray(v.materials) &&
    v.materials.every((m) => typeof m?.id === 'string' && typeof m.name === 'string') &&
    Array.isArray(v.profiles) &&
    v.profiles.every((p) => typeof p?.id === 'string' && typeof p.key === 'string' && typeof p.name === 'string') &&
    Array.isArray(v.open) &&
    v.open.every(
      (o) => typeof o?.pieceId === 'string' && Array.isArray(o.profileIds) && o.profileIds.every((x: unknown) => typeof x === 'string'),
    )
  );
};

function countertopsJob(input: SheetCountertopsJobInput['countertops']): SheetSvg {
  if (
    typeof input.sheet !== 'string' ||
    !SHEET_SIZES.includes(input.size) ||
    !Array.isArray(input.pieces) ||
    !namesOk(input.names)
  )
    throw new Error('sheet_input');
  const pieces: CountertopSheetPiece[] = [];
  for (const o of input.pieces) {
    const r = parseStoredObject(o);
    if (r.ok && r.object.type === 'countertop_piece') pieces.push({ id: r.object.id, data: r.object.data });
  }
  const svgs = countertopSheetFor(input.sheet, input.size, pieces, input.names).map((d) =>
    d.marks ? drawInArea(d.list, d.scale, d.area) : sheetSvg(d.list, { scale: d.scale ?? 1, area: d.area }),
  );
  return { markup: svgs.map((s) => s.markup).join(''), shown: [] };
}

// EZD-1119: R1's table, captions and notes at scale 1 in their areas (no print marks), then each render's image.
function finishRendersJob(input: SheetFinishRendersJobInput['finishRenders']): SheetSvg {
  if (
    typeof input.sheet !== 'string' ||
    !SHEET_SIZES.includes(input.size) ||
    !Array.isArray(input.rows) ||
    !Array.isArray(input.renders)
  )
    throw new Error('sheet_input');
  const parts = finishRendersSheetFor(input.sheet, input.size, input.rows, input.renders);
  if (parts === null) return { markup: '', shown: [] };
  const urls = new Map(input.renders.map((r) => [r.id, r.url]));
  const markup = parts.drawings.map((d) => sheetSvg(d.list, { scale: 1, area: d.area }).markup);
  for (const image of parts.images) {
    const url = urls.get(image.id);
    if (typeof url === 'string' && url !== '') markup.push(sheetImageSvg(image, url));
  }
  return { markup: markup.join(''), shown: [] };
}

// EZD-810: each placed detail of the sheet, its drawing at its scale then its bubble, blocks and check row.
function detailsJob(input: SheetDetailsJobInput['details']): SheetSvg {
  if (typeof input.sheet !== 'string' || !SHEET_SIZES.includes(input.size) || !Array.isArray(input.details))
    throw new Error('sheet_input');
  const markup: string[] = [];
  const shown = new Set<string>();
  for (const o of input.details) {
    const r = parseStoredObject(o);
    if (!r.ok || r.object.type !== 'detail') continue;
    const d = r.object.data;
    if (d.placement === null || d.placement.sheet !== input.sheet) continue;
    const parts = detailSheetParts(d, input.sheet, d.placement.position, input.size);
    const drawing = sheetSvg(parts.drawing.list, { scale: parts.drawing.scale, area: parts.drawing.area });
    const paper = sheetSvg(parts.paper.list, { scale: 1, area: parts.paper.area });
    markup.push(`<g data-detail-id="${escapeXml(r.object.id)}">${drawing.markup}${paper.markup}</g>`);
    shown.add(r.object.id);
  }
  return { markup: markup.join(''), shown: [...shown].sort() };
}

const floorsOk = (f: unknown): f is SheetFloor[] =>
  Array.isArray(f) && f.every((x) => typeof x?.id === 'string' && typeof x.name === 'string');

// EZD-738: the riser sheet, each table at scale 1 in its own rectangle.
function tradeTableJob(input: SheetTradeTableJobInput['riser']): SheetSvg {
  if (
    typeof input !== 'object' ||
    input === null ||
    typeof input.sheet !== 'string' ||
    !SHEET_SIZES.includes(input.size) ||
    !Array.isArray(input.objects) ||
    !floorsOk(input.floors)
  )
    throw new Error('sheet_input');
  const drawn = riserSheetFor(input.sheet, input.size, input.objects, input.floors);
  return {
    markup: drawn.map((d) => sheetSvg(d.list, { scale: d.scale, area: d.area }).markup).join(''),
    shown: [],
  };
}

export function sheetJob(input: unknown): SheetJobSvg {
  if (typeof input === 'object' && input !== null && 'riser' in input) {
    const t = (input as Partial<SheetTradeTableJobInput>).riser;
    if (typeof t !== 'object' || t === null) throw new Error('sheet_input');
    return tradeTableJob(t);
  }
  if (typeof input === 'object' && input !== null && 'tileWalls' in input) throw new Error('sheet_tile_lazy');
  if (typeof input === 'object' && input !== null && 'details' in input) {
    const details = (input as Partial<SheetDetailsJobInput>).details;
    if (typeof details !== 'object' || details === null) throw new Error('sheet_input');
    return detailsJob(details);
  }
  if (typeof input === 'object' && input !== null && 'finishRenders' in input) {
    const finish = (input as Partial<SheetFinishRendersJobInput>).finishRenders;
    if (typeof finish !== 'object' || finish === null) throw new Error('sheet_input');
    return finishRendersJob(finish);
  }
  if (typeof input === 'object' && input !== null && 'countertops' in input) {
    const countertops = (input as Partial<SheetCountertopsJobInput>).countertops;
    if (typeof countertops !== 'object' || countertops === null) throw new Error('sheet_input');
    return countertopsJob(countertops);
  }
  if (typeof input === 'object' && input !== null && 'table' in input) {
    const table = (input as Partial<SheetTableJobInput>).table;
    if (typeof table !== 'object' || table === null) throw new Error('sheet_input');
    return tableJob(table);
  }
  if (typeof input === 'object' && input !== null && 'fixtures' in input) {
    const fixtures = (input as Partial<SheetFixturesJobInput>).fixtures;
    if (typeof fixtures !== 'object' || fixtures === null) throw new Error('sheet_input');
    return fixturesJob(fixtures);
  }
  if (typeof input === 'object' && input !== null && 'panelSheet' in input) {
    const panelSheet = (input as Partial<SheetPanelJobInput>).panelSheet;
    if (typeof panelSheet !== 'object' || panelSheet === null) throw new Error('sheet_input');
    return panelSheetJob(panelSheet);
  }
  if (typeof input === 'object' && input !== null && 'ecNote' in input) {
    const ecNote = (input as Partial<SheetEcNoteJobInput>).ecNote;
    if (typeof ecNote !== 'object' || ecNote === null) throw new Error('sheet_input');
    return ecNoteJob(ecNote);
  }
  const {
    objects,
    level,
    scale,
    fit,
    area,
    view,
    sheet,
    elevation,
    rcp,
    electrical,
    plumbing,
    cabinet,
    custom,
    removed,
    planSymbols,
  } = readInput(input);
  // EZD-708a: an RCP viewport is drawn by the lazy RCP module (runSheetJob).
  if (rcp === true) throw new Error('sheet_rcp_lazy');
  // EZD-708b: an electrical viewport is drawn by the lazy electrical module (runSheetJob).
  if (electrical === true) throw new Error('sheet_electrical_lazy');
  // EZD-738: a plumbing viewport is drawn by its lazy module (runSheetJob).
  if (plumbing === true) throw new Error('sheet_plumbing_lazy');
  // EZD-3080: a K-1 viewport is drawn by the lazy cabinet plan module (runSheetJob).
  if (cabinet === true) throw new Error('sheet_cabinet_lazy');
  // EZD-3082: an X-1 viewport is drawn by the lazy custom sheet module (runSheetJob).
  if (custom === true) throw new Error('sheet_custom_lazy');
  if (elevation === undefined) {
    const kind = planSheetKind(sheet);
    return drawInArea(
      viewportDrawingList(objects, level, view, kind, planSymbols),
      scale,
      area,
      removedDrawingList(objects, removed ?? [], level, view, kind, planSymbols),
      fit,
    );
  }
  const svgs = elevationViewportLists(objects, level, view, elevation.walls, area, scale).map((c) => {
    const svg = drawInArea(c.list, scale, c.area);
    return c.face === null || c.frame === null
      ? svg
      : { ...svg, markup: elevationGroup(c.list, scale, c.area, c.face, c.frame, level, svg.markup) };
  });
  return { markup: svgs.map((s) => s.markup).join(''), shown: [...new Set(svgs.flatMap((s) => s.shown))].sort() };
}

// EZD-708a: the worker's job: an RCP viewport through the lazy RCP module, anything else through sheetJob.
// EZD-708b: an electrical viewport through the lazy electrical module.
export async function runSheetJob(input: unknown): Promise<SheetJobSvg> {
  if (typeof input === 'object' && input !== null && (input as { rcp?: unknown }).rcp === true) {
    const { rcpSheetJob } = await import('../lazy/rcp-sheet');
    return rcpSheetJob(input);
  }
  if (typeof input === 'object' && input !== null && (input as { electrical?: unknown }).electrical === true) {
    const { electricalSheetJob } = await import('../lazy/electrical-sheet');
    return electricalSheetJob(input);
  }
  // EZD-738: the plumbing layout and the tiled wall elevations through their lazy modules.
  if (typeof input === 'object' && input !== null && (input as { plumbing?: unknown }).plumbing === true) {
    const { plumbingSheetJob } = await import('../lazy/plumbing-sheet');
    return plumbingSheetJob(input);
  }
  // EZD-3080: the K-1 cabinet plan through its lazy module.
  if (typeof input === 'object' && input !== null && (input as { cabinet?: unknown }).cabinet === true) {
    const { cabinetSheetJob } = await import('../lazy/cabinet-sheet');
    return cabinetSheetJob(input);
  }
  // EZD-3082: the X-1 Custom sheet through its lazy module.
  if (typeof input === 'object' && input !== null && (input as { custom?: unknown }).custom === true) {
    const { customSheetJob } = await import('../lazy/custom-sheet');
    return customSheetJob(input);
  }
  if (typeof input === 'object' && input !== null && 'tileWalls' in input) {
    const { tileWallsSheetJob } = await import('../lazy/tile-sheet');
    return tileWallsSheetJob((input as SheetTileWallsJobInput).tileWalls);
  }
  return sheetJob(input);
}

// The scale that fits the drawing to the area, at NTS_FILL.
export function ntsScale(list: DrawingList, area: SheetArea): number {
  const b = drawingListBounds(list);
  const w = b === null ? 0 : b.maxX - b.minX;
  const h = b === null ? 0 : b.maxY - b.minY;
  const fit = Math.min(w > 0 ? area.width / w : Infinity, h > 0 ? area.height / h : Infinity);
  return Number.isFinite(fit) ? fit * NTS_FILL : 1;
}
