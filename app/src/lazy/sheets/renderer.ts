// EZD-702b (phase-07 EZD-702b "builds each sheet as SVG from the EZD-238 drawing list in a worker; only the open sheet
// is drawn live"; 11 rule 3, rule 7): the sheet renderer. One render is one job on the worker pool: the open floor's
// stored objects in, the sheet SVG markup out. Its own lazy chunk, loaded by the Sheets screen the first time a plan
// sheet is drawn, so neither it nor the drawing code is in the Plan bundle.
// EZD-703 (S13 Rail: Viewport; AC-EZD-703-1): a sheet is drawn viewport by viewport. Each plan viewport is one job: its
// floor (the lowest when it names none or a floor since deleted), its view and its scale, in its column of the
// drawing area (lib/sheets/viewport.ts viewportAreas); the markup of the jobs is joined in viewport order.
// EZD-707 (AC-EZD-707-1): an elevation viewport is one job too, on its floor, with the walls added to it; the worker
// lays out its elevations (workers/sheet-job.ts).
// EZD-3090a (spec "Out of scope": the reflected ceiling plan; AC-EZD-3090a-1): the RCP sheet and its fixture schedule
// job (EZD-708a) are gone.
// EZD-708c (AC-EZD-708c-1, -2): on the panel sheet (E2.0 with one floor) the panel schedules and load calcs Add to
// E2.0 placed on the permit set are one more job (lib/sheets/panel-sheet-table.ts).
// EZD-708b (AC-EZD-708b-1): on an electrical sheet (E1.0, E2.0 ...) each plan viewport draws the electrical plan
// (`electrical`), and the EC verification note is one more job, the sheet's general notes block at the bottom of the
// notes column (lib/sheets/electrical-kinds.ts).
// EZD-738 (AC-EZD-738-1, -2): on a plumbing layout sheet (P-1 ...) each plan viewport draws the plumbing layout
// (`plumbing`); the riser sheet's diagram and d.f.u. table is one more job; on a tile sheet (A7.0 ...) the floor's tiled wall elevations are one more job, under the plan
// viewports (lib/sheets/trade-tables.ts tileSheetPlan).
// EZD-3091 (spec "Out of scope": mechanical sheets): the mechanical layout and the equipment schedule are removed.
// EZD-720 (AC-EZD-720-1): a countertop sheet of the client set (A8.0, A9.0) is one job, the model's pieces with the
// names it prints (lib/sheets/countertop-sheet.ts).
// EZD-810 (AC-EZD-810-1): on a details sheet the placed details are one more job (`details`), whatever its viewports.
// EZD-1119 (AC-EZD-1119-1): R1.0 and its continuations are one job (`finishRenders`): the finish schedule rows and the
// client-ready renders the Sheets screen read, with their signed links (lib/sheets/renders-sheet.ts).
// EZD-3083 (AC-EZD-3083-1 to -3): the plan symbols of the catalog items the model links (`planSymbols`, as the Sheets
// screen reads them) go with each plan viewport on A-1, A-2, D-1, E-1 and P-1, so each item draws its sheet's symbol.
import type { SheetPlanSymbols } from '../../lib/sheets/catalog-symbols';
import {
  newSheetNumber,
  type ModelLayer,
  type SheetArea,
  type SheetSize,
  type SheetSvg,
  type StoredObject,
  type ViewportScale,
} from '@ezdraft/geometry';
import type { FinishScheduleRow } from '../../lib/sheets/finish-schedule';
import { isFinishRendersSheet, type SheetRender } from '../../lib/sheets/renders-sheet';
import { CUSTOM_SHEET, isCountertopSheet } from '../../lib/sheets/sheet-set';
import type { CountertopSheetNames } from '../../lib/sheets/countertop-sheet';
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import { resolveOpenFloor } from '../../editor/floors/floors';
import type { Objects } from '../../editor/model/patches';
import { sheetDrawingArea } from '../../lib/sheets/sheet-set';
import {
  fitsPlanScale,
  planSheetKind,
  viewportAreas,
  viewportScaleFactor,
  type SheetViewport,
} from '../../lib/sheets/viewport';
import { schedulePage, schedulePlan, scheduleRowsOf } from '../../lib/sheets/cabinet-schedule-table';
import {
  SHEET_JOB,
  type SheetEcNoteJobInput,
  type SheetPanelJobInput,
  type SheetJobInput,
  type SheetTableJobInput,
  type SheetCountertopsJobInput,
  type SheetDetailsJobInput,
  type SheetFinishRendersJobInput,
} from '../../workers/sheet-job';
import { isElectricalSheet, panelSheetNumber } from '../../lib/sheets/electrical-kinds';
import { placedPanelSheets } from '../../lib/sheets/panel-sheet-table';
import { listFloors } from '../../editor/floors/floors';
import {
  CABINET_ELEVATIONS_SHEET,
  CABINET_PLAN_SHEET,
  isRiserSheet,
  tradeLayoutFloor,
} from '../../lib/sheets/trade-sheets';
import { tileSheetLevel, tileSheetPlan, wallTileFaces } from '../../lib/sheets/trade-tables';
import type { SheetJobSvg, SheetTileWallsJobInput, SheetTradeTableJobInput } from '../../workers/sheet-job';

export type SheetRenderRequest = {
  objects: Objects;
  size: SheetSize;
  // EZD-3089: a viewport with a null id (a sheet's default) is a plan drawn at its fitted scale (fitsPlanScale).
  viewports: readonly (Omit<SheetViewport, 'id' | 'sheet'> & { id?: string | null })[];
  // EZD-707: the sheet's number; a schedule sheet (A4.0 and its continuations) also draws the cabinet schedule.
  sheet?: string;
  // EZD-720: the catalog, edge profile and open offer names a countertop sheet prints; none when absent.
  names?: CountertopSheetNames;
  // EZD-718: objects removed since the last sent revision, as stored there; each plan viewport (not the trade or
  // elevation ones) marks where they were, for their revision clouds.
  removed?: readonly StoredObject[];
  // EZD-1119: R1's finish schedule rows and printed renders (each with its signed 1600 px link); R1 draws nothing
  // until they are read.
  finish?: { rows: readonly FinishScheduleRow[]; renders: readonly (SheetRender & { url: string | null })[] };
  // EZD-3083: the plan symbols of the catalog items the model links, by id; absent, none.
  planSymbols?: SheetPlanSymbols;
  // EZD-3082: X-1's saved layer combination (the set's customLayers); absent, X-1 draws all ten layers.
  customLayers?: readonly ModelLayer[];
};

export type SheetRenderer = {
  // The sheet SVG of the sheet's plan and elevation viewports, or null when the model has no floor or the sheet
  // neither.
  // EZD-3089: when a plan was fitted, `viewportScales` holds each request viewport's scale in list order, a fitted
  // plan's as it was drawn.
  render(request: SheetRenderRequest): Promise<(SheetSvg & { viewportScales?: ViewportScale[] }) | null>;
  dispose(): void;
};

type AnyJobInput =
  | SheetJobInput
  | SheetTableJobInput
  | SheetEcNoteJobInput
  | SheetPanelJobInput
  | SheetCountertopsJobInput
  | SheetTradeTableJobInput
  | SheetTileWallsJobInput
  | SheetDetailsJobInput
  | SheetFinishRendersJobInput;
export type RunSheetJob = (input: AnyJobInput) => Promise<SheetJobSvg>;

// EZD-708b: the EC verification note job of an electrical sheet, or null on any other sheet.
// EZD-3085: with `stacked` (a plan viewport of the sheet moved a symbol), the general notes job of any sheet, which
// also prints the stacked-symbols note.
export function sheetEcNoteJobInput(request: SheetRenderRequest, stacked = false): SheetEcNoteJobInput | null {
  if (request.sheet === undefined) return null;
  if (stacked) return { ecNote: { sheet: request.sheet, size: request.size, stacked: true } };
  if (!isElectricalSheet(request.sheet)) return null;
  return { ecNote: { sheet: request.sheet, size: request.size } };
}

// EZD-708c (AC-EZD-708c-1): the panel sheet's job, what Add to E2.0 placed on the permit set; null on any other sheet
// or while nothing is placed.
export function sheetPanelJobInput(request: SheetRenderRequest): SheetPanelJobInput | null {
  if (request.sheet === undefined) return null;
  const floorCount = listFloors(request.objects).length;
  if (request.sheet !== panelSheetNumber(floorCount)) return null;
  const entries = placedPanelSheets(request.objects);
  if (entries.length === 0) return null;
  return { panelSheet: { sheet: request.sheet, size: request.size, floorCount, entries: [...entries] } };
}

// EZD-720: the countertop job of a countertop sheet, or null on any other sheet or with no piece in the model.
export function sheetCountertopsJobInput(request: SheetRenderRequest): SheetCountertopsJobInput | null {
  if (!isCountertopSheet(request.sheet) || request.sheet === undefined) return null;
  const pieces = [...storedOf(request.objects)].filter((o) => o.type === 'countertop_piece');
  if (pieces.length === 0) return null;
  const names = request.names ?? { materials: [], profiles: [], open: [] };
  return { countertops: { sheet: request.sheet, size: request.size, pieces, names } };
}

// EZD-1119: the R1 job of R1.0 or a continuation, or null on any other sheet or before its data is read.
export function sheetFinishRendersJobInput(request: SheetRenderRequest): SheetFinishRendersJobInput | null {
  if (request.sheet === undefined || !isFinishRendersSheet(request.sheet) || request.finish === undefined) return null;
  return {
    finishRenders: {
      sheet: request.sheet,
      size: request.size,
      rows: [...request.finish.rows],
      renders: [...request.finish.renders],
    },
  };
}

// EZD-810: the details job of a sheet some detail is placed on, or null when none is.
export function sheetDetailsJobInput(request: SheetRenderRequest): SheetDetailsJobInput | null {
  if (request.sheet === undefined) return null;
  const details = [...storedOf(request.objects)].filter((o) => {
    if (o.type !== 'detail') return false;
    const placement = (o.data as { placement?: { sheet?: unknown } | null }).placement;
    // EZD-3075b: a detail placed before the renumbering names the old sheet (A5.0), the worker reads it as A-4.
    return typeof placement?.sheet === 'string' && newSheetNumber(placement.sheet) === request.sheet;
  });
  if (details.length === 0) return null;
  return { details: { sheet: request.sheet, size: request.size, details } };
}

// EZD-738: the model's floors, lowest first, as the sheets name them.
function sheetFloors(objects: Objects): { id: string; name: string }[] {
  return listFloors(objects).map(({ id, name }) => ({ id, name }));
}

// EZD-738: the floor a tile sheet draws and its tiled wall faces; null on any other sheet or with no floor.
function tileSheetOf(request: SheetRenderRequest): { level: string; faces: number } | null {
  if (request.sheet === undefined) return null;
  const level = tileSheetLevel(request.sheet, sheetFloors(request.objects));
  if (level === null) return null;
  return { level, faces: wallTileFaces(storedOf(request.objects), level).length };
}

// EZD-738: the riser sheet's job, or the tile sheet's tiled wall elevations; none on any
// other sheet.
export function sheetTradeJobInputs(request: SheetRenderRequest): (SheetTradeTableJobInput | SheetTileWallsJobInput)[] {
  if (request.sheet === undefined) return [];
  const floors = sheetFloors(request.objects);
  const job = () => ({ sheet: request.sheet!, size: request.size, objects: [...storedOf(request.objects)], floors });
  if (isRiserSheet(request.sheet, floors.length)) return [{ riser: job() }];
  const tile = tileSheetOf(request);
  if (tile === null || tile.faces === 0) return [];
  return [
    { tileWalls: { sheet: request.sheet, size: request.size, level: tile.level, objects: [...storedOf(request.objects)] } },
  ];
}

// EZD-707: the cabinet schedule job of a schedule sheet, or null when the sheet prints no table.
export function sheetTableJobInput(request: SheetRenderRequest): SheetTableJobInput | null {
  if (request.sheet === undefined) return null;
  const page = schedulePage(request.sheet);
  if (page === null) return null;
  const rows = scheduleRowsOf(storedOf(request.objects));
  if (schedulePlan(request.size, rows.length).pages[page] === undefined) return null;
  return { table: { sheet: request.sheet, size: request.size, rows } };
}

function* storedOf(objects: Objects): Iterable<StoredObject> {
  for (const [id, v] of objects) yield { id, type: v.type, schema_version: v.schemaVersion, data: v.data };
}

// The area the sheet's viewports share: the drawing area, or the part of it above A4.0's cabinet schedule (EZD-707),
// or a tile sheet's tiled wall elevations (EZD-738).
// EZD-3095: one function, so a 3D line drawing (sheets-screen/sheet-viewport-3d.ts) takes the same column.
export function sheetViewportArea(request: SheetRenderRequest): SheetArea {
  const table = sheetTableJobInput(request);
  const tile = tileSheetOf(request);
  return table !== null && request.sheet !== undefined && schedulePage(request.sheet) === 0
    ? schedulePlan(request.size, table.table.rows.length).elevations
    : tile !== null
      ? tileSheetPlan(request.size, tile.faces).drawing
      : sheetDrawingArea(request.size);
}

// Each viewport's column of that area, in list order.
export function sheetViewportAreas(request: SheetRenderRequest): SheetArea[] {
  return viewportAreas(sheetViewportArea(request), request.viewports.length);
}

// The jobs' inputs, one per plan or elevation viewport: every stored object (the worker keeps those on the floor and in the view)
// and where the viewport goes. Empty when the model has no floor.
export function sheetJobInputs(request: SheetRenderRequest): SheetJobInput[] {
  return viewportJobInputs(request).map((j) => j.input);
}

// EZD-3089: each job input with the index of the viewport it draws.
function viewportJobInputs(request: SheetRenderRequest): { input: SheetJobInput; at: number }[] {
  if (resolveOpenFloor(request.objects, null) === null) return [];
  const objects: StoredObject[] = [];
  for (const [id, v] of request.objects)
    objects.push({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
  const electrical = isElectricalSheet(request.sheet);
  // EZD-738: a plumbing layout sheet, and a tile sheet's plans above its tiled wall elevations.
  const trade = tradeLayoutFloor(request.sheet, listFloors(request.objects).length)?.trade;
  const areas = sheetViewportAreas(request);
  const out: { input: SheetJobInput; at: number }[] = [];
  request.viewports.forEach((vp, i) => {
    if (vp.kind !== 'plan' && vp.kind !== 'elevation') return;
    const level = resolveOpenFloor(request.objects, vp.level);
    if (level === null) return;
    const input: SheetJobInput = { objects, level, scale: viewportScaleFactor(vp.scale), area: areas[i]!, view: vp.view };
    if (fitsPlanScale(vp)) input.fit = true;
    if (vp.kind === 'elevation') {
      input.elevation = { walls: [...(vp.walls ?? [])] };
      // EZD-3081: K-2's elevation viewport draws the cabinet elevations (lazy/cabinet-sheet).
      if (request.sheet === CABINET_ELEVATIONS_SHEET) input.cabinet = true;
    }
    else if (electrical) {
      input.electrical = true;
      if (request.planSymbols !== undefined) input.planSymbols = { ...request.planSymbols };
    }
    else if (trade === 'plumbing') {
      input.plumbing = true;
      if (request.planSymbols !== undefined) input.planSymbols = { ...request.planSymbols };
    }
    // EZD-3080: K-1 draws the cabinet plan with its codes.
    else if (request.sheet === CABINET_PLAN_SHEET) input.cabinet = true;
    // EZD-3082: X-1 draws the plan with the set's saved layer combination, all dark.
    else if (request.sheet === CUSTOM_SHEET) {
      input.custom = true;
      if (request.customLayers !== undefined) input.customLayers = [...request.customLayers];
    }
    else {
      // EZD-3076: A-1 and A-2 print their plans through the layer table (workers/sheet-job.ts viewportDrawingList).
      if (planSheetKind(request.sheet) !== null) {
        input.sheet = request.sheet;
        if (request.planSymbols !== undefined) input.planSymbols = { ...request.planSymbols };
      }
      if (request.removed !== undefined && request.removed.length > 0) input.removed = [...request.removed];
    }
    out.push({ input, at: i });
  });
  return out;
}

function poolRun(): { run: RunSheetJob; pool: WorkerPool } {
  const pool = createWorkerPool({
    create: () =>
      new Worker(new URL('../../workers/sheet.worker.ts', import.meta.url), { type: 'module' }),
    size: 1,
  });
  return { run: (input) => pool.run<SheetJobSvg>(SHEET_JOB, input), pool };
}

export function createSheetRenderer(run?: RunSheetJob): SheetRenderer {
  let made: { run: RunSheetJob; pool: WorkerPool | null } | null =
    run === undefined ? null : { run, pool: null };
  return {
    async render(request) {
      const table = sheetTableJobInput(request);
      const planInputs = viewportJobInputs(request);
      const inputs: AnyJobInput[] = planInputs.map((j) => j.input);
      if (table !== null) inputs.push(table);
      const ecNote = sheetEcNoteJobInput(request);
      if (ecNote !== null) inputs.push(ecNote);
      const panelSheet = sheetPanelJobInput(request);
      if (panelSheet !== null) inputs.push(panelSheet);
      const countertops = sheetCountertopsJobInput(request);
      if (countertops !== null) inputs.push(countertops);
      inputs.push(...sheetTradeJobInputs(request));
      const details = sheetDetailsJobInput(request);
      if (details !== null) inputs.push(details);
      const finish = sheetFinishRendersJobInput(request);
      if (finish !== null) inputs.push(finish);
      if (inputs.length === 0) return null;
      made ??= poolRun();
      const run = made.run;
      const svgs = await Promise.all(inputs.map((input) => run(input)));
      // EZD-3085: a plan viewport that moved a symbol gives the sheet the stacked-symbols note, once, in the general
      // notes block: that block is drawn again with the note, in the place of the one drawn without it.
      const notes = svgs.some((s) => s.stackedSymbols === true) ? sheetEcNoteJobInput(request, true) : null;
      if (notes !== null) {
        const at = ecNote === null ? -1 : inputs.indexOf(ecNote);
        const svg = await run(notes);
        if (at === -1) svgs.push(svg);
        else svgs[at] = svg;
      }
      // EZD-3089: each fitted plan's scale, back on its viewport.
      const viewportScales = request.viewports.map((v) => v.scale);
      let fitted = false;
      planInputs.forEach(({ input, at }, j) => {
        const taken = svgs[j]?.scale;
        if (input.fit !== true || taken === undefined) return;
        viewportScales[at] = taken;
        fitted = true;
      });
      return {
        markup: svgs.map((s) => s.markup).join(''),
        shown: [...new Set(svgs.flatMap((s) => s.shown))].sort(),
        ...(fitted ? { viewportScales } : {}),
      };
    },
    dispose() {
      made?.pool?.dispose();
      made = null;
    },
  };
}
