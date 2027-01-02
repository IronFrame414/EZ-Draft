// EZD-2032 (moved out of handlers/pdf-export.ts, EZD-715 and later): the pages of one sheet set, built from a list
// of stored objects exactly as the export job prints them, so the PDF and the client page's sheet images
// (handlers/client-sheet-images.ts, AC-EZD-2032-1) show the same sheets in the same order with the same drawings.
//
// The set and the floors are read as the Sheets screen reads them (server/sheets/sheets.ts): the lowest-id live set
// object of the kind (with `setId`, that set object; EZD-719 records it on sent_package), else the default set;
// floors by order, then id. Each plan viewport's drawing list is built as the sheet worker builds it
// (workers/sheet-job.ts viewportDrawingList) for its floor (the lowest when it names none or a floor since deleted)
// and view, in its column of the drawing area.
// EZD-810 (AC-EZD-810-1): the permit set prints the details placed on A5.0 and its continuations (A5.1 ...), each
// drawn from lib/sheets/detail-sheet.ts as the Sheets screen draws it (R7).
// EZD-1119 (AC-EZD-1119-1; vault/build/assumptions/EZD-1119.md Settled "Which renders print", "R1.0 layout", "The
// drawing list has no image item": "In the PDF: the 1600 px copy"): R1.0 and its continuations print the finish
// schedule of the objects given and the client-ready renders (one per code), each render's 1600 px copy placed as a
// sheet image (lib/sheets/renders-sheet.ts), as the Sheets screen draws them.
// EZD-3096 (AC-EZD-3096-1 to -4): each '3d' viewport prints its saved view's hidden-line drawing as stroked vector lines
// in its column, worked out as the Sheets screen works it (pdf-export/sheet-3d-lines.ts).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  customSheetLayers,
  parseStoredObject,
  type DetailData,
  type DrawingList,
  type SheetSetData,
  type SheetSetKind,
  type StoredObject,
  SHEET_SIZES,
  type SheetSize,
  type ViewportKind,
  type ViewportScale,
} from '@ezdraft/geometry';
import { isScopeTrade } from '../../../lib/projects/new-project';
import {
  CUSTOM_SHEET,
  defaultSheetSetData,
  sheetDrawingArea,
  isCountertopSheet,
  sheetsForSet,
  withCountertopSheets,
  withFloorSheets,
  type Sheet,
  type SheetFloor,
} from '../../../lib/sheets/sheet-set';
import {
  countertopSheetFor,
  type CountertopSheetNames,
  type CountertopSheetPiece,
} from '../../../lib/sheets/countertop-sheet';
import {
  fitsPlanScale,
  sheetScaleLabel,
  sheetViewports,
  viewportAreas,
  viewportScaleFactor,
  planSheetKind,
} from '../../../lib/sheets/viewport';
import { AS_NOTED } from '../../../lib/title-block/sheet-title-block';
import {
  elevationViewportLists,
  fittedPlanScale,
  removedDrawingList,
  viewportDrawingList,
} from '../../../workers/sheet-job';
import { catalogItemIdOf, planSymbolsOf, type SheetPlanSymbols } from '../../../lib/sheets/catalog-symbols';
import type { PlanSymbols } from '../../../lib/catalog/view-data';
import { withoutRcpSheet } from '../../../lib/sheets/rcp-sheet-removed';
import { isElectricalSheet, sheetGeneralNotesFor } from '../../../lib/sheets/electrical-kinds';
import { livePanelSheets, panelSheetTables } from '../../../lib/sheets/panel-sheet-table';
import {
  SCHEDULE_SHEET,
  schedulePlan,
  scheduleRowsOf,
  scheduleTableFor,
  withScheduleSheets,
} from '../../../lib/sheets/cabinet-schedule-table';
import { clearOfStamp, stampBoxArea, type StampProfile } from '../../../lib/submittal-profiles/enforcement';
import type { Database } from '../../db/database.types';
import {
  CABINET_ELEVATIONS_SHEET,
  CABINET_PLAN_SHEET,
  isTradeSheet,
  tradeFacts,
  tradeLayoutFloor,
  withTradeSheets,
} from '../../../lib/sheets/trade-sheets';
import { riserSheetFor, tileSheetLevel, tileSheetPlan } from '../../../lib/sheets/trade-tables';
import { placedDetailSheets, withDetailSheets } from '../../../lib/sheets/detail-series';
import { detailSheetParts } from '../../../lib/sheets/detail-sheet';
import type { PdfImage, PdfSheet, PdfViewport } from './write-pdf';
import { finishScheduleRefs, finishScheduleRows, finishSelectionIds, parsedObjects } from '../../../lib/sheets/finish-schedule';
import {
  FINISH_RENDERS_SHEET,
  finishRendersSheetFor,
  withFinishRendersSheets,
} from '../../../lib/sheets/renders-sheet';
import { downloadRenderPreviews, readFinishSelections, readSheetRenders } from '../../sheets/finish-renders';
import { KEYNOTES_TITLE, keynotesBlock, sheetKeynotes, sheetPointNotes } from '../../../lib/sheets/sheet-notes';
import type { PdfSheetNotes } from './sheet-notes-pdf';
import { readSavedViewCameras, sheet3dLines } from './sheet-3d-lines';

type Db = SupabaseClient<Database>;

export type SetPagesInput = {
  tenantId: string;
  projectId: string;
  objects: readonly StoredObject[];
  // project.scope_trades (the set's trade sheets).
  scopeTrades: readonly string[];
  kind: SheetSetKind;
  // The set object to print; absent or null, the lowest-id set object of the kind, else the default set.
  setId?: string | null;
  // EZD-727 (S15c Stamp box size and position): the submittal profile's stamp box; absent, the default (the title
  // block's stamp area).
  stamp?: StampProfile | null;
  // EZD-718: objects a permit revision removed, as stored in the revision before it; each plain plan viewport carries
  // where they were (PdfViewport `removed`) for their revision clouds.
  removed?: readonly StoredObject[];
};

export type SetPages = {
  data: SheetSetData;
  // The set's sheets in set order.
  sheets: Sheet[];
  pages: Map<string, PdfSheet>;
};

// EZD-720: the names the client set's countertop sheets print, as the Sheets screen reads them: the company's catalog
// materials the pieces use, its edge profiles, and the project's open edge offers.
async function readCountertopNames(
  db: Db,
  tenantId: string,
  projectId: string,
  pieces: readonly CountertopSheetPiece[],
): Promise<CountertopSheetNames> {
  const materialIds = [
    ...new Set(pieces.flatMap((p) => (p.data.attributes.materialItemId === null ? [] : [p.data.attributes.materialItemId]))),
  ];
  const [materials, profiles, offers] = await Promise.all([
    materialIds.length === 0
      ? Promise.resolve({ data: [] as { id: string; name: string }[], error: null })
      : db.from('catalog_item').select('id, name').eq('tenant_id', tenantId).in('id', materialIds),
    db.from('edge_profile').select('id, key, name').eq('tenant_id', tenantId).order('position'),
    db
      .from('selection_offer')
      .select('subject_id, choices')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('kind', 'edge_profile')
      .eq('status', 'open'),
  ]);
  if (materials.error) throw materials.error;
  if (profiles.error) throw profiles.error;
  if (offers.error) throw offers.error;
  return {
    materials: materials.data.map(({ id, name }) => ({ id, name })),
    profiles: profiles.data.map(({ id, key, name }) => ({ id, key, name })),
    open: offers.data.map((o) => ({ pieceId: o.subject_id, profileIds: o.choices })),
  };
}

// EZD-3083 (spec "Flattened plan sheets" "Each catalog item draws the symbol defined for that sheet"; AC-EZD-3083-1
// to -3): the plan symbols of the catalog items the model's appliances and cabinet boxes link, as the Sheets screen
// reads them, so A-1, A-2, D-1, E-1 and P-1 print each item's own symbol. Filtered by the company id; none read when
// nothing is linked.
export async function readPlanSymbols(
  db: Db,
  tenantId: string,
  objects: readonly StoredObject[],
): Promise<SheetPlanSymbols | undefined> {
  const ids = [
    ...new Set(
      objects.flatMap((o) => {
        if (o.type !== 'fixture' && o.type !== 'cabinet_box') return [];
        const id = catalogItemIdOf(o);
        return id === null ? [] : [id.toLowerCase()];
      }),
    ),
  ];
  if (ids.length === 0) return undefined;
  const items = await db.from('catalog_item').select('id, plan_symbols').eq('tenant_id', tenantId).in('id', ids);
  if (items.error) throw items.error;
  const out: Record<string, PlanSymbols> = {};
  for (const i of items.data as { id: string; plan_symbols: unknown }[]) {
    const symbols = planSymbolsOf(i.plan_symbols);
    if (symbols !== null) out[i.id] = symbols;
  }
  return out;
}

const removedOf = (removed: DrawingList | undefined): { removed?: DrawingList } =>
  removed === undefined ? {} : { removed };

// EZD-2111 (AC-EZD-2111-1 to -4): the text, keynotes and callouts placed on the sheet with the sheet rail (the set's
// `annotations`, paper inches of the set's size) and its KEYNOTES box, every keynote in number order, as the preview.
function notesOf(
  data: SheetSetData,
  sheet: string,
  sizes: { KEY_TITLE_PT: number; KEY_LABEL_PT: number } | null,
): { notes?: PdfSheetNotes } {
  const notes = sheetPointNotes(data.annotations, sheet);
  if (notes.length === 0 || sizes === null) return {};
  const rows = sheetKeynotes(notes);
  const box = keynotesBlock(data.size, rows.length);
  return {
    notes: {
      notes,
      keynotes: box === null ? null : { ...box, title: KEYNOTES_TITLE, rows },
      titlePt: sizes.KEY_TITLE_PT,
      labelPt: sizes.KEY_LABEL_PT,
    },
  };
}

// The set and the floors, as the Sheets screen reads them (server/sheets/sheets.ts): the lowest-id live set object of
// the kind (with `setId`, that set object), else the default set; floors by order, then id.
function readSetAndFloors(
  objects: readonly StoredObject[],
  kind: SheetSetKind,
  setId: string | null | undefined,
): { data: SheetSetData; floors: SheetFloor[] } {
  let setData: SheetSetData | null = null;
  const floorRows: (SheetFloor & { order: number })[] = [];
  for (const stored of objects) {
    if (stored.type !== 'floor' && stored.type !== 'sheet_set') continue;
    const parsed = parseStoredObject(stored);
    if (!parsed.ok) continue;
    if (parsed.object.type === 'floor')
      floorRows.push({ id: parsed.object.id, name: parsed.object.data.name, order: parsed.object.data.order });
    else if (parsed.object.type === 'sheet_set' && setData === null && parsed.object.data.kind === kind &&
        (setId == null || parsed.object.id === setId))
      setData = parsed.object.data;
  }
  const floors: SheetFloor[] = floorRows
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, name }) => ({ id, name }));
  // EZD-3090a (AC-EZD-3090a-1): a set saved with the removed RCP sheet prints without it and its notes.
  return { data: withoutRcpSheet(setData ?? defaultSheetSetData(kind)), floors };
}

// EZD-2246: what a set's plan viewports are drawn with, read once for the set: the linked catalog items' plan symbols
// and the lazy sheet modules its sheets need, the Custom sheet's layers and the profile's stamp box.
export type PlanContext = {
  objects: readonly StoredObject[];
  data: SheetSetData;
  floors: readonly SheetFloor[];
  planSymbols: SheetPlanSymbols | undefined;
  electricalSheet: typeof import('../../../lazy/electrical-sheet') | null;
  plumbingSheet: typeof import('../../../lazy/plumbing-sheet') | null;
  cabinetSheet: typeof import('../../../lazy/cabinet-sheet') | null;
  tileSheet: typeof import('../../../lazy/tile-sheet') | null;
  customSheet: typeof import('../../../lazy/custom-sheet') | null;
  customLayers: ReturnType<typeof customSheetLayers>;
  stampBox: ReturnType<typeof stampBoxArea>;
  scheduleRowCount: number;
};

export async function readPlanContext(
  db: Db,
  input: {
    tenantId: string;
    objects: readonly StoredObject[];
    data: SheetSetData;
    floors: readonly SheetFloor[];
    // The set's sheet numbers.
    sheets: readonly string[];
    stamp?: StampProfile | null | undefined;
  },
): Promise<PlanContext> {
  const { data, floors, sheets } = input;
  // EZD-3083: the linked catalog items' plan symbols.
  const planSymbols = await readPlanSymbols(db, input.tenantId, input.objects);
  // EZD-708b: the electrical plan drawing is a lazy module too, loaded only when the set has an electrical sheet.
  const electricalSheet = sheets.some((s) => isElectricalSheet(s)) ? await import('../../../lazy/electrical-sheet') : null;
  // EZD-738: the plumbing and tile drawings are lazy modules too, loaded only when the set has their sheets.
  const plumbingSheet = sheets.some((s) => tradeLayoutFloor(s, floors.length)?.trade === 'plumbing')
    ? await import('../../../lazy/plumbing-sheet')
    : null;
  // EZD-3080: the K-1 cabinet plan, loaded only when the set has K-1. EZD-3081: and K-2's cabinet elevations.
  const cabinetSheet = sheets.some((s) => s === CABINET_PLAN_SHEET || s === CABINET_ELEVATIONS_SHEET)
    ? await import('../../../lazy/cabinet-sheet')
    : null;
  const tileSheet = sheets.some((s) => tileSheetLevel(s, floors) !== null) ? await import('../../../lazy/tile-sheet') : null;
  // EZD-3082: the X-1 Custom sheet, loaded only when the set has X-1; it prints the set's saved layer combination
  // (all ten when none was saved), never the layer eyes of whoever exports.
  const customSheet = sheets.includes(CUSTOM_SHEET) ? await import('../../../lazy/custom-sheet') : null;
  return {
    objects: input.objects,
    data,
    floors,
    planSymbols,
    electricalSheet,
    plumbingSheet,
    cabinetSheet,
    tileSheet,
    customSheet,
    customLayers: customSheetLayers(data.customLayers),
    // EZD-727: a stamp box other than the default is drawn in its corner of the drawing area on every permit sheet,
    // and the drawings move clear of it.
    stampBox: data.kind === 'permit' && input.stamp ? stampBoxArea(data.size, input.stamp) : null,
    scheduleRowCount: scheduleRowsOf(input.objects).length,
  };
}

// EZD-2246 (AC-EZD-2246-3): one sheet's viewports, each one's column, its floor, a plan's drawing list, and the scale
// each prints at (the title block's): a default plan viewport at the largest standard scale that fits its column
// (EZD-3089, workers/sheet-job.ts fittedPlanScale, as the preview), any other at its own. The PDF export and the
// issue checklist's Plan scale row both take the scale from here.
export function sheetPlans(p: PlanContext, sheet: string) {
  const { objects, data, floors } = p;
  const vps = sheetViewports(data, sheet, floors);
  const floorIds = new Set(floors.map((f) => f.id));
  // EZD-708b: an electrical sheet prints its plans as the electrical plan, and the EC verification note.
  const electrical = isElectricalSheet(sheet);
  // EZD-738: a plumbing layout sheet prints its plans as the plumbing layout; a tile sheet prints its
  // floor's tiled wall elevations under its plans.
  const trade = isTradeSheet(sheet) ? tradeLayoutFloor(sheet, floors.length)?.trade : undefined;
  // EZD-3080: K-1 prints its plans as the cabinet plan with its codes, as the preview draws them.
  const cabinetPlan = sheet === CABINET_PLAN_SHEET && p.cabinetSheet !== null;
  const customPlan = sheet === CUSTOM_SHEET && p.customSheet !== null;
  const tileLevel = tileSheetLevel(sheet, floors);
  const tileWalls =
    tileLevel === null || p.tileSheet === null ? [] : p.tileSheet.tileWallDrawings(objects, tileLevel, data.size);
  const areas = viewportAreas(
    clearOfStamp(
      sheet === SCHEDULE_SHEET
        ? schedulePlan(data.size, p.scheduleRowCount).elevations
        : tileLevel !== null
          ? tileSheetPlan(data.size, tileWalls.length).drawing
          : sheetDrawingArea(data.size),
      p.stampBox,
    ),
    vps.length,
  );
  // EZD-3076: A-1 and A-2 print their plans through the layer table, as the preview draws them.
  const planKind = planSheetKind(sheet);
  // EZD-3089: each viewport's scale as printed (the title block's), a fitted plan's once its drawing is known.
  const shownScales = vps.map((v) => v.scale);
  const levels: (string | undefined)[] = [];
  const lists: (DrawingList | undefined)[] = [];
  vps.forEach((vp, i) => {
    if (vp.kind !== 'plan' && vp.kind !== 'elevation') return;
    const level = vp.level !== null && floorIds.has(vp.level) ? vp.level : floors[0]?.id;
    levels[i] = level;
    if (level === undefined || vp.kind !== 'plan') return;
    const list =
      electrical && p.electricalSheet !== null
        ? p.electricalSheet.electricalViewportDrawingList(objects, level, vp.view, p.planSymbols)
        : trade === 'plumbing' && p.plumbingSheet !== null
          ? p.plumbingSheet.plumbingViewportDrawingList(objects, level, vp.view, p.planSymbols)
          : cabinetPlan
            ? p.cabinetSheet!.cabinetViewportDrawingList(objects, level, vp.view)
            : customPlan
              ? p.customSheet!.customViewportDrawingList(objects, level, p.customLayers)
              : viewportDrawingList(objects, level, vp.view, planKind, p.planSymbols);
    lists[i] = list;
    // EZD-3089: a default plan viewport prints at the largest standard scale that fits its column, as the preview.
    if (fitsPlanScale(vp)) shownScales[i] = fittedPlanScale(list, areas[i]!);
  });
  return {
    vps,
    areas,
    levels,
    lists,
    tileWalls,
    shownScales,
    planKind,
    // A trade plan (electrical, plumbing, K-1, X-1) carries no revision clouds of removed objects.
    tradePlan: electrical || trade === 'plumbing' || cabinetPlan || customPlan,
  };
}

// EZD-2246 (AC-EZD-2246-2, -3): each viewport of the set's `sheets` with the scale its sheet prints it at
// (sheetPlans), in set order, for the issue checklist's minimum scale check: on the set's own paper (`size`), and on
// each paper size (`bySize`), so the Sheets screen's live row is right the moment the set's paper changes.
export type ShownScale = { sheet: string; kind: ViewportKind; scale: ViewportScale; fitted: boolean };
export async function setShownScales(
  db: Db,
  input: {
    tenantId: string;
    objects: readonly StoredObject[];
    kind: SheetSetKind;
    sheets: readonly string[];
    stamp?: StampProfile | null;
  },
): Promise<{ size: SheetSize; bySize: Record<SheetSize, ShownScale[]> }> {
  const { data, floors } = readSetAndFloors(input.objects, input.kind, null);
  const ctx = await readPlanContext(db, { ...input, data, floors });
  const shownOn = (size: SheetSize): ShownScale[] => {
    const onSize: PlanContext = {
      ...ctx,
      data: { ...data, size },
      stampBox: data.kind === 'permit' && input.stamp ? stampBoxArea(size, input.stamp) : null,
    };
    return input.sheets.flatMap((sheet) => {
      const { vps, shownScales } = sheetPlans(onSize, sheet);
      return vps.map((v, i) => ({ sheet, kind: v.kind, scale: shownScales[i]!, fitted: fitsPlanScale(v) }));
    });
  };
  const bySize = Object.fromEntries(SHEET_SIZES.map((size) => [size, shownOn(size)])) as Record<SheetSize, ShownScale[]>;
  return { size: data.size, bySize };
}

export async function buildSetPages(db: Db, input: SetPagesInput): Promise<SetPages> {
  const { data, floors } = readSetAndFloors(input.objects, input.kind, input.setId);
  const trades = input.scopeTrades.filter(isScopeTrade);
  // EZD-707: the cabinet schedule prints on A4.0 under the elevations and continues on A4.1, as the preview.
  const scheduleRows = scheduleRowsOf(input.objects);
  // EZD-720 (AC-EZD-720-1, -2): the client set prints the countertop sheets while the model has a piece; the permit
  // set never does.
  const pieces: CountertopSheetPiece[] = [];
  for (const stored of input.objects) {
    if (stored.type !== 'countertop_piece') continue;
    const parsed = parseStoredObject(stored);
    if (parsed.ok && parsed.object.type === 'countertop_piece')
      pieces.push({ id: parsed.object.id, data: parsed.object.data });
  }
  // EZD-738 (AC-EZD-738-1): the permit set prints the plumbing and tile sheets while the model has that trade's data,
  // as the Sheets screen lists them. EZD-3091: no mechanical sheet (spec "Out of scope").
  // EZD-810 (AC-EZD-810-1): the details placed on A5.0 and its continuations (A5.1 ...) print as the preview draws them.
  const details: { id: string; data: DetailData }[] = [];
  for (const stored of input.objects) {
    if (stored.type !== 'detail') continue;
    const parsed = parseStoredObject(stored);
    if (parsed.ok && parsed.object.type === 'detail' && parsed.object.data.placement !== null)
      details.push({ id: parsed.object.id, data: parsed.object.data });
  }
  // EZD-1119: R-1's rows and renders, read only when the set holds it. EZD-3136: the rows read the filled slots and
  // the project's selections (material and spec only), never the catalog's supplier, lead time or price.
  const hasR1 = sheetsForSet(data.kind, trades).some((x) => x.number === FINISH_RENDERS_SHEET);
  const finishRefs = hasR1 ? finishScheduleRefs(parsedObjects(input.objects)) : [];
  const [finishSelections, finishRenders] = hasR1
    ? await Promise.all([
        readFinishSelections(db, input.projectId, finishSelectionIds(finishRefs), input.tenantId),
        readSheetRenders(db, input.projectId),
      ])
    : [[], []];
  const finishRows = finishScheduleRows(finishRefs, finishSelections);
  const previews = finishRenders.length === 0 ? new Map<string, Uint8Array>() : await downloadRenderPreviews(db, finishRenders);
  const sheets = withFinishRendersSheets(
    withDetailSheets(
    withCountertopSheets(
      withTradeSheets(
        withScheduleSheets(withFloorSheets(sheetsForSet(data.kind, trades), floors), data.size, scheduleRows.length),
        data.kind,
        tradeFacts(input.objects),
        floors,
      ),
      data.kind,
      pieces.length,
    ),
    data.kind,
    placedDetailSheets(details.map((d) => ({ type: 'detail', data: d.data }))),
  ),
    data.size,
    finishRows,
    finishRenders.length,
  );
  const countertopNames = sheets.some((s) => isCountertopSheet(s.number))
    ? await readCountertopNames(db, input.tenantId, input.projectId, pieces)
    : null;

  // EZD-2246: how each plan viewport is drawn and the scale it prints at (the checklist reads the same).
  const plans = await readPlanContext(db, {
    tenantId: input.tenantId,
    objects: input.objects,
    data,
    floors,
    sheets: sheets.map((s) => s.number),
    stamp: input.stamp,
  });
  const { planSymbols, cabinetSheet, stampBox } = plans;
  // EZD-2111: the KEYNOTES box's sizes are the symbol key's (sheet-key.ts, a lazy module), loaded only when the set has
  // notes.
  const keySizes = (data.annotations ?? []).some((a) => a.kind !== 'cloud')
    ? await import('../../../lazy/sheets-screen/sheet-key')
    : null;
  // EZD-3096: the saved views' cameras, read only when a sheet has a 3D line drawing.
  const views3d = sheets.some((s) => sheetViewports(data, s.number, floors).some((v) => v.kind === '3d'))
    ? await readSavedViewCameras(db, input.tenantId, input.projectId)
    : [];
  const pages = new Map<string, PdfSheet>();
  for (const sheet of sheets) {
    const { vps, areas, levels, lists, tileWalls, shownScales, planKind, tradePlan } = sheetPlans(plans, sheet.number);
    const viewports: PdfViewport[] = [];
    vps.forEach((vp, i) => {
      const level = levels[i];
      if (level === undefined) return;
      // EZD-3081: K-2's elevation viewport prints each cabinet elevation in its own cell, as the preview draws them.
      if (vp.kind === 'elevation' && sheet.number === CABINET_ELEVATIONS_SHEET && cabinetSheet !== null) {
        const scale = viewportScaleFactor(vp.scale);
        for (const cell of cabinetSheet.cabinetElevationViewportLists(input.objects, level, vp.view, areas[i]!, scale))
          viewports.push({ list: cell.list, scale, area: cell.area });
        return;
      }
      // EZD-707: an elevation viewport prints each of its elevations in its own cell, as the preview draws them.
      if (vp.kind === 'elevation') {
        const scale = viewportScaleFactor(vp.scale);
        for (const cell of elevationViewportLists(input.objects, level, vp.view, vp.walls ?? [], areas[i]!, scale))
          viewports.push({ list: cell.list, scale, area: cell.area });
        return;
      }
      const list = lists[i];
      if (list === undefined) return;
      viewports.push({
        list,
        scale: viewportScaleFactor(shownScales[i]!),
        area: areas[i]!,
        ...(tradePlan
          ? {}
          : removedOf(removedDrawingList(input.objects, input.removed ?? [], level, vp.view, planKind, planSymbols))),
      });
    });
    // EZD-3096: the sheet's 3D line drawings, each in its viewport's column.
    const lines3d = await sheet3dLines({ objects: input.objects, viewports: vps, areas, views: views3d });
    const table = scheduleTableFor(sheet.number, data.size, scheduleRows);
    if (table !== null) viewports.push({ list: table.list, scale: 1, area: table.area, marks: false });
    // EZD-738 (AC-EZD-738-1, -2): the tiled wall elevations and the riser diagram with its d.f.u. table, as the preview
    // draws them.
    for (const w of tileWalls) viewports.push({ list: w.list, scale: w.scale, area: w.area });
    for (const t of riserSheetFor(sheet.number, data.size, input.objects, floors))
      viewports.push({ list: t.list, scale: t.scale, area: t.area, marks: false });
    // EZD-3085: the general notes carry the stacked-symbols note, once, when a plan viewport moved a symbol.
    const stacked = viewports.some((v) => (v.list.stackedSymbols?.length ?? 0) > 0);
    for (const line of sheetGeneralNotesFor(sheet.number, data.size, stacked) ?? [])
      viewports.push({ list: line.list, scale: 1, area: line.area, marks: false });
    // EZD-708c (AC-EZD-708c-1): the panel sheet prints what Add to E2.0 placed on the set, as the preview: only
    // the panels still in the model.
    const placedPanels = livePanelSheets(
      data.panelSheets ?? [],
      input.objects.filter((o) => o.type === 'panel').map((o) => o.id),
    );
    for (const t of panelSheetTables(sheet.number, data.size, floors.length, placedPanels) ?? [])
      viewports.push({ list: t.list, scale: 1, area: t.area, marks: false });
    if (countertopNames !== null)
      for (const d of countertopSheetFor(sheet.number, data.size, pieces, countertopNames))
        viewports.push(d.marks ? { list: d.list, scale: d.scale, area: d.area } : { list: d.list, scale: d.scale ?? 1, area: d.area, marks: false });
    // EZD-810: each placed detail of this sheet, its drawing at its scale and its bubble, blocks and check row.
    if (data.kind === 'permit')
      for (const d of details) {
        if (d.data.placement?.sheet !== sheet.number) continue;
        const parts = detailSheetParts(d.data, sheet.number, d.data.placement.position, data.size);
        viewports.push({ list: parts.drawing.list, scale: parts.drawing.scale, area: parts.drawing.area, marks: false });
        viewports.push({ list: parts.paper.list, scale: 1, area: parts.paper.area, marks: false });
      }
    // EZD-1119: R1's table, captions and notes (no print marks), and each render's 1600 px copy whose file read.
    const images: PdfImage[] = [];
    const finish = finishRendersSheetFor(sheet.number, data.size, finishRows, finishRenders);
    if (finish !== null) {
      for (const d of finish.drawings) viewports.push({ list: d.list, scale: 1, area: d.area, marks: false });
      for (const image of finish.images) {
        const bytes = previews.get(image.id);
        if (bytes !== undefined) images.push({ id: image.id, box: image.box, bytes });
      }
    }
    pages.set(sheet.number, {
      number: sheet.number,
      title: sheet.title,
      scaleLabel: sheetScaleLabel(shownScales.map((scale) => ({ scale }))) ?? AS_NOTED,
      stampAreas: data.kind === 'permit',
      ...(stampBox === null ? {} : { stampBox }),
      viewports,
      ...(lines3d.length === 0 ? {} : { views3d: lines3d.map((v) => ({ savedView: v.savedView, lines: v.lines })) }),
      ...(images.length === 0 ? {} : { images }),
      ...notesOf(data, sheet.number, keySizes),
      // EZD-2244: the plan symbols the page's drawings were drawn with, so its legend keys what they printed.
      ...(planSymbols === undefined || Object.keys(planSymbols).length === 0 ? {} : { planSymbols }),
    });
  }

  return { data, sheets, pages };
}
