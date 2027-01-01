// EZD-702a (S13 Layout, Controls; AC-EZD-702a-1): the Sheets screen's state, shared by its left panel, canvas and
// status bar items. It holds the project's two sets (GET /api/projects/[id]/sheet-sets, EZD-726), the chosen set and
// the open sheet, and the sheet preview's fit zoom. Opening a sheet from the list, the strip or Previous / Next all go
// through open().
// EZD-702b (phase-07 EZD-702b; 11 rule 2 "only what is on screen"; AC-EZD-702b-2): while the screen is shown it draws
// the open sheet through the sheet renderer (app/src/lazy/sheets, loaded on the first plan sheet). It watches the model
// only while shown, so an edit on the Plan tab draws no sheet; showing the screen again draws the open sheet once if
// the model changed meanwhile.
// EZD-706 (S13 Validation "Key: only symbols and abbreviations actually used; updates when objects are added or
// removed; placement per set"; AC-EZD-706-1): while shown, the open sheet's symbol key is worked out from the model
// (lib/sheets/symbol-key) on the same watch, for every sheet (the cover carries the key under "On cover only").
// EZD-1975 (AC-EZD-1975-1): a model update that changes nothing the sheet draws (a save's answer putting the server's
// numbers in the model, which can land after a return to Sheets) is not drawn again (same-drawing.ts).
// EZD-728 (AC-EZD-728-1): load() also reads the notes the set prints on its cover (GET /api/projects/[id]/notes,
// EZD-714). A failed notes answer leaves the cover without notes; it never fails the screen.
// EZD-703 (S13 Rail: Viewport; AC-EZD-703-1): the open sheet's viewports are read from the model's live sheet_set
// object (viewport-edit.ts) on the same watch; the sheet is drawn when it has a plan viewport, each viewport in its
// view and scale. editViewport() writes one viewport change to the model through the editor's store (Edit model, plus
// the edit lock, is the caller's check, as for the plan's tools). Each set's sheets follow the model's floors
// (withFloorSheets, Q-0509): a floor added or removed in the editor adds or removes its plan sheets at once.
// EZD-716 (S13 Layout "Inspector: Issue checklist"; AC-EZD-716-1): the issue checklist (GET
// /api/projects/[id]/code-check?checklist=1) is read with the sets and again each time the screen is shown, so a fix
// made on the Plan tab and saved shows here. reloadChecklist() reads it again (after a warning is accepted). The
// "Load calc complete" row is worked out here from the live model's main panel (editor/electrical, as the electrical
// status bar), with the project's edition from the answer, and again when the model changes.
// EZD-707 (R24; AC-EZD-707-1, -3): a sheet with an elevation viewport is drawn too (its floor's elevations), and the
// walls Add elevation offers for the open sheet's first elevation viewport are worked out on the same watch;
// addElevation() adds one (lib/sheets/viewport.ts addElevationChange) through editViewport.
// EZD-717 (S13 Controls "Issue Rev n"; AC-EZD-717-1): load() also reads the permit set's issued revisions, the next
// number and whether the member may issue it (GET /api/projects/[id]/issue). issue() drains the outbox (setSync), posts
// the issue with the live load calc, then follows the issue's PDF job until its link is ready, and reads the sets
// again so the sheets show the new draft revision and the title block's revisions table.
// EZD-720 (AC-EZD-720-1, -2): the client set's countertop sheets (A8.0, A9.0) follow the live model's pieces
// (withCountertopSheets), as the floors do; the permit set never holds them. A countertop sheet is drawn by the sheet
// renderer with the names it prints (catalog materials, edge profiles, open edge offers), read once, the first time
// one is drawn; a failed read draws it without them.
// EZD-724 (S13 Decision 3; AC-EZD-724-1, -2): the "All dimensions typed" row is worked out on the live model too
// (liveDimensionFacts): its drawn-only dimensions, less the live permit set's acknowledged ones. issue() first
// dismisses the shown ones itself when the member may edit (setCanEdit), so the set is saved by the drain before the
// issue and the open editor holds what the issue froze; otherwise the server adds them under the edit lock. dismissDimensions() writes the shown ones to the permit set through the editor's store (Edit model, plus the
// edit lock, is the caller's check). A successful issue adds the ones the issue acknowledged (its answer), so the row
// is gone at once although the issue wrote the set on the server.
// EZD-704 (S13 Rail controls; AC-EZD-704-1): the sheet rail's tool, the open sheet's notes (text, keynotes, callouts,
// manual clouds) read from the live set on the same watch, and the note picked with Select. placeAnnotation() and
// removeAnnotation() write one change to the set through the editor's store (Edit model, plus the lock, is the
// caller's check), so a placed note is saved with the model and is there after a reload. Pan moves the preview by
// `pan` (CSS pixels); opening another sheet puts it back. Check on the rail opens the code check results with a run
// (`review`).
// EZD-810 (AC-EZD-810-1): a sheet a detail is placed on (A5.0, A5.1 ...) draws its details through the renderer's
// details job, and the permit set takes A5.0's continuation sheets the placed details name (lib/sheets/detail-series.ts).
// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export"; AC-EZD-3095-2, -3): a sheet's '3d' viewports
// draw the hidden-line drawing of their saved 3D view (sheet-viewport-3d.ts), worked out on the same watch while the
// screen is shown and again when the model changes; only the viewport and its view reference are stored. The saved
// views are read (GET /api/projects/[id]/camera-views) the first time a 3D viewport is shown or Add 3D line drawing is
// pressed, and again on each showing after that. place3d() adds one through editViewport, one undo step.
import {
  MODEL_LAYERS,
  parseStoredObject,
  type CalloutKind,
  type KeyPlacement,
  type ModelLayer,
  type ModelObject,
  type Point,
  type SheetAnnotation,
  type SheetSetKind,
  type SheetSize,
  type StoredObject,
} from '@ezdraft/geometry';
import { listFloors, resolveOpenFloor } from '../../editor/floors/floors';
import type { Change, Objects } from '../../editor/model/patches';
import { lazyModule } from '../../lib/lazy/lazy-module';
import {
  CUSTOM_SHEET,
  isCountertopSheet,
  withCountertopSheets,
} from '../../lib/sheets/sheet-set';
import { NO_COUNTERTOP_NAMES, type CountertopSheetNames } from '../../lib/sheets/countertop-sheet';
import {
  CABINET_ELEVATIONS_SHEET,
  factObjectsOf,
  isRiserSheet,
  tradeFacts,
  tradeLayoutFloor,
  withTradeSheets,
  type TradeFacts,
} from '../../lib/sheets/trade-sheets';
import { isRcpSheet } from '../../lib/sheets/fixture-schedule-table';
import type { SheetRcpChecks } from '../../lib/sheets/rcp-checks';
import { withFloorSheets, type SetNotes, type Sheet, type SheetFloor, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import {
  addElevationChange,
  sheetDrawsModel,
  type SheetViewport,
  type ViewportChange,
} from '../../lib/sheets/viewport';
import { addableWalls, type AddableWall } from '../../lib/sheets/elevation-sheet';
import { schedulePage, scheduleRowsOf, withScheduleSheets } from '../../lib/sheets/cabinet-schedule-table';
import { isElectricalSheet } from '../../lib/sheets/electrical-kinds';
import { placedDetailSheets, withDetailSheets } from '../../lib/sheets/detail-series';
import type {
  FinishRef,
  FinishScheduleRow,
  FinishSelection,
} from '../../lib/sheets/finish-schedule';

// EZD-1119: the finish schedule rules read the room index and cabinet footprints; loaded on first use so the Sheets
// screen's own chunks (and the editor route's list of them) stay as they were.
// R1's page layout (lib/sheets/renders-sheet.ts) is loaded with them, for the same reason.
const finishSchedule = lazyModule(() =>
  Promise.all([import('../../lib/sheets/finish-schedule'), import('../../lib/sheets/renders-sheet')]).then(
    ([rows, pages]) => ({ ...rows, withFinishRendersSheets: pages.withFinishRendersSheets }),
  ),
);
import type { SheetRender } from '../../lib/sheets/renders-sheet';
import type { TileSignoff } from '../../lib/sheets/tile-signoff';

// R1.0 or one of its continuations (R1.1 ...), as lib/sheets/renders-sheet.ts finishRendersPage reads it.
// EZD-3075a: R-1 and its continuations R-1.1 ...
const isFinishRendersSheet = (number: string): boolean => /^R-1(?:\.[1-9]\d*)?$/.test(number);
import { detailNamedBy, detailOfCallout } from './sheet-detail-open';
import {
  acknowledgeDimensionsChange,
  annotationEditChange,
  liveSheetSet,
  openSheetViewports,
  readSetData,
  setDataChange,
  setAnnotations,
  viewportEditChange,
} from './viewport-edit';
import { belowMinimumScale } from '../../lib/submittal-profiles/enforcement';
import {
  nextCalloutLabel,
  nextKeynoteNumber,
  sheetAnnotations,
  type SheetTool,
} from './sheet-annotations';
import { parseSetNotes } from './cover-sheet';
import { parseAbbreviations, type Abbreviation } from '../../lib/sheets/sheet-abbreviations';
import { sameDrawing } from './same-drawing';
import { COVER_SHEET, sheetSymbolKey, type SheetKey } from './sheet-key';
import { workAreaPlan, type WorkAreaPlan } from './work-area-plan';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import {
  drawnOnlyDimensions,
  issueChecklist,
  LOAD_CALC_SHEET,
  type DimensionFacts,
  type IssueChecklist,
  type LoadCalcFacts,
  type ProjectIssueFacts,
  type ScaleFacts,
} from '../../lib/sheets/issue-checklist';
import { panelRows } from '../../editor/electrical/electrical';
import { panelLoadCalc } from '../../editor/electrical/existing-panel';
import { storedLoadCalc } from '../../editor/electrical/load-calc-view';
import type { SheetRenderer } from '../sheets';
import type { ClientVersion, IssuedRevision } from '../../lib/sheets/revisions';
import {
  cloudedSheets,
  hiddenCloudIds,
  hideCloud,
  revisionNoteFor,
  sheetClouds,
  withRevisionNote,
  type SheetCloud,
} from '../../lib/sheets/revision-clouds';
import {
  createApplianceDefaults,
  type ApplianceDefaultsSource,
} from '../../lib/appliance-ratings/defaults-source';
import { createCatalogSpecs } from '../../lib/catalog/catalog-specs';
// EZD-3083 (spec "Flattened plan sheets" "Each catalog item draws the symbol defined for that sheet"; AC-EZD-3083-1 to
// -3): the plan symbols of the catalog items the model's appliances and cabinet boxes link are read from each item's
// detail (GET /api/catalog/[id]) when the linked items change, and go to the renderer, so A-1, A-2, D-1, E-1 and P-1
// draw each item's own symbol, as the PDF prints them; until read (or when a read fails) items draw by the layer table.
// The store reads them with view-data alone, so it shares no new module (and no new chunk) with the sheet drawings.
import type { SheetPlanSymbols } from '../../lib/sheets/catalog-symbols';
import { viewDataOf } from '../../lib/catalog/view-data';
import { new3dViewport } from '../../lib/sheets/viewport';
import {
  createHiddenLineRunner,
  readSavedViews,
  sheet3dDrawings,
  type RunHiddenLine,
  type SavedViewRef,
  type View3dItem,
} from './sheet-viewport-3d';

// EZD-717: where the Issue button is. `blocked` carries the checklist gates the server named.
export type IssueRun =
  | { kind: 'idle' }
  | { kind: 'issuing'; rev: number }
  | { kind: 'generating'; rev: number; percent: number }
  | { kind: 'done'; rev: number; file: { name: string; link: string } | null }
  | { kind: 'pdf_failed'; rev: number }
  | { kind: 'blocked'; gates: string[] }
  | { kind: 'unsaved' }
  | { kind: 'failed' };

export type IssueState = {
  load: 'loading' | 'ready' | 'failed';
  revisions: IssuedRevision[];
  // The number the next issue gives (0 before Rev 0).
  nextRev: number;
  // Whether the member holds Issue permit sets (Rev 0) or Issue revisions (Rev 1+); the button is hidden otherwise.
  canIssue: boolean;
  run: IssueRun;
  // EZD-718: the objects changed since the last sent revision (the server's draft; empty before Rev 0) and the
  // client sends (Version N) the revision log lists before Rev 0.
  draft: string[];
  versions: ClientVersion[];
  // The draft's removed objects as they were in the last sent revision; their clouds stand where they were.
  removed: StoredObject[];
};

// EZD-718: the revision being drafted as the open screen shows it: its number (null before Rev 0), the open sheet's
// clouds, the sheets carrying one (in set order), and the note typed under the log's draft row.
export type RevisionView = {
  rev: number | null;
  clouds: SheetCloud[];
  sheets: string[];
  note: string;
  // Each sent Rev 1+ revision's sheets (by its number), for its log row when it has no description.
  sentSheets: Record<number, string[]>;
};

const NO_REVISION: RevisionView = { rev: null, clouds: [], sheets: [], note: '', sentSheets: {} };

const NO_REMOVED: readonly StoredObject[] = [];

// EZD-718: one removed object as the issue answer carries it (its stored row in the last sent version).
const isStoredObject = (v: unknown): v is StoredObject =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as StoredObject).id === 'string' &&
  typeof (v as StoredObject).type === 'string' &&
  typeof (v as StoredObject).schema_version === 'number' &&
  typeof (v as StoredObject).data === 'object';

const isClientVersion = (v: unknown): v is ClientVersion =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as ClientVersion).versionNo === 'number' &&
  typeof (v as ClientVersion).sentAt === 'string';

// EZD-717: the editor's outbox, drained before an issue (as the send dialog does).
// EZD-718: `subscribe`, when given, tells the screen a save landed, so the draft's clouds follow saved edits.
export type SheetsSync = {
  flush(): Promise<void>;
  getState(): { status: string };
  subscribe?(listener: (state: { status: string }, previous: { status: string }) => void): () => void;
};

export type SheetsScreenState = {
  load: 'loading' | 'ready' | 'failed';
  sets: SheetSetSummary[];
  // EZD-710: the project's title block from the same answer; null until loaded.
  titleBlock: ProjectTitleBlock | null;
  // EZD-728: the cover's general and required notes; null until loaded or when they could not be read.
  notes: SetNotes | null;
  kind: SheetSetKind;
  // The open sheet's number; null while the chosen set has no sheets.
  open: string | null;
  // The preview's zoom (shown size over printed size), null until the preview is measured.
  zoom: number | null;
  // The open sheet's drawing: its SVG markup in paper inches, for the sheet and size it was drawn for.
  drawing: { sheet: string; size: SheetSize; markup: string } | null;
  // Sheet renders asked of the renderer since the screen was made.
  renders: number;
  // EZD-706: the open sheet's symbol key, for the set kind and sheet it was worked out for; null when it has none.
  key: { kind: SheetSetKind; sheet: string; key: SheetKey } | null;
  // EZD-619 (Q-0787): the cover's work-area plan from the live model, worked out while A0.0 is open; null otherwise
  // or when the project has no work area.
  workArea: WorkAreaPlan | null;
  // EZD-703: the open sheet's viewports, in order; empty while no sheet is open. The model's floors, lowest first,
  // for the viewport tool's floor choice.
  viewports: SheetViewport[];
  floors: { id: string; name: string }[];
  // EZD-707: the walls Add elevation offers on the open sheet (those its first elevation viewport does not draw yet);
  // empty when the sheet has no elevation viewport or there is no model.
  elevationWalls: AddableWall[];
  // EZD-716: the issue checklist; null until read. `checklistLoad` is 'failed' when the last read failed.
  checklist: IssueChecklist | null;
  checklistLoad: 'loading' | 'ready' | 'failed';
  // EZD-717: the Issue button and the revision log.
  issue: IssueState;
  // EZD-704: the sheet rail's tool; the open sheet's notes in the order placed; the note Select picked; the preview's
  // pan offset (CSS pixels); the code check results over the canvas (`run` when Check on the rail opened them).
  tool: SheetTool;
  annotations: SheetAnnotation[];
  selected: string | null;
  pan: { x: number; y: number };
  review: { run: boolean; n: number } | null;
  // EZD-722 (S13 States "Empty: default set listed with blank viewports and a note to draw or import first"): the
  // model has no wall and no room yet (the rule the 3D view's empty state uses). False with no model.
  empty: boolean;
  // EZD-718: the draft revision's clouds and marks.
  revision: RevisionView;
  // EZD-734: the tile layout's client sign-off from the same answer (who and when, or changed since); null before
  // any sign-off or until loaded.
  tileSignoff: TileSignoff | null;
  // EZD-2146 (S13 Rail: Title block; AC-EZD-2146-1): whether the member holds Settings > Title block, from the same
  // answer (false until loaded); and how many times Viewport on the sheet rail was pressed, so the left panel's
  // viewport tool comes into view and takes the focus on each press.
  canEditTitleBlock: boolean;
  viewportCalls: number;
  // EZD-3095: the open sheet's 3D line drawings (in memory only), for the sheet and size they were drawn for; the
  // project's saved 3D views; and whether the Add 3D line drawing form is open.
  views3d: { sheet: string; size: SheetSize; items: View3dItem[] } | null;
  savedViews: { status: 'idle' | 'loading' | 'ready' | 'failed'; views: SavedViewRef[] };
  place3d: boolean;
};

// EZD-704: what the sheet rail places; the id, the sheet and the keynote or callout number are the store's.
export type AnnotationInput =
  | { kind: 'text'; at: Point; text: string }
  | { kind: 'keynote'; at: Point; text: string }
  | { kind: 'callout'; at: Point; callout: CalloutKind; target: string }
  | { kind: 'cloud'; boundary: Point[] };

// EZD-3082: what the screen reads of the Plan's layer eyes.
export type SheetsPlanLayers = { get(id: ModelLayer): { readonly visible: boolean } };

// EZD-3082: the layers shown in `layers`, in the spec's order.
export function planLayersShown(layers: SheetsPlanLayers): ModelLayer[] {
  return MODEL_LAYERS.filter((l) => layers.get(l).visible);
}

const sameLayers = (a: readonly ModelLayer[] | undefined, b: readonly ModelLayer[]): boolean =>
  a !== undefined && a.length === b.length && a.every((l, i) => l === b[i]);

// The model the sheets draw (the editor's routed store).
export type SheetsModelSource = {
  getState(): { objects: Objects };
  subscribe(listener: () => void): () => void;
  // EZD-703: one undoable model edit (ModelStore.applyEdit); a source without it is read-only.
  applyEdit?(changes: Change[]): string[];
};

// EZD-716: the main panel's load calc (the first panel, as the electrical status bar reads it). EZD-614: with the
// company's appliance rating defaults (AC-EZD-614-1).
export function liveLoadCalc(
  objects: Objects,
  edition: string,
  defaults: Readonly<Record<string, number>>,
): LoadCalcFacts {
  const main = panelRows(objects)[0];
  if (main === undefined) return { state: 'none' };
  const r = panelLoadCalc(objects, main.id, defaults, undefined, necEditionOf(edition));
  if (r === null) return { state: 'none' };
  if (!r.ok) return { state: 'error' };
  return { state: 'done', edition, serviceAmps: r.service?.amps ?? null, pass: r.service?.pass ?? null };
}

// EZD-615: the NEC edition of a project code edition key (the EV charger line differs under 2020, NE4-008).
const necEditionOf = (edition: string) => (edition === 'fbc8_nec2020' ? 'nec2020' : 'nec2023');

// EZD-717: the issue's stored load calc (03c electrical_calc), from the live model's main panel; null without one.
// EZD-615: the method is the panel's stored one (the Optional method toggle), standard with no stored calc.
export function liveElectricalCalc(
  objects: Objects,
  edition: string,
  defaults: Readonly<Record<string, number>>,
): {
  case: 'proposed';
  method: 'standard' | 'optional';
  inputs: Record<string, unknown>;
  results: Record<string, unknown>;
} | null {
  const main = panelRows(objects)[0];
  if (main === undefined) return null;
  const r = panelLoadCalc(objects, main.id, defaults, undefined, necEditionOf(edition));
  if (r === null || !r.ok) return null;
  return {
    case: 'proposed',
    method: storedLoadCalc(objects, main.id).method,
    inputs: { panelId: main.id, edition },
    results: JSON.parse(JSON.stringify(r)) as Record<string, unknown>,
  };
}

// EZD-724: the "All dimensions typed" facts on the live model: its drawn-only dimensions, and the live permit set's
// acknowledged ones (the server's while the model holds no permit set), with those an issue from this screen
// acknowledged on the server.
export function liveDimensionFacts(
  objects: Objects,
  saved: DimensionFacts | undefined,
  issued: ReadonlySet<string>,
): DimensionFacts {
  const plain: { id: string; type: string; data: unknown }[] = [];
  for (const [id, v] of objects)
    if (v.type === 'wall' || v.type === 'dimension') plain.push({ id, type: v.type, data: v.data });
  const set = liveSheetSet(objects, 'permit');
  const acknowledged = set === null ? (saved?.acknowledged ?? []) : (set.data.acknowledgedDimensions ?? []);
  return { drawnOnly: drawnOnlyDimensions(plain), acknowledged: [...acknowledged, ...issued] };
}

// EZD-727: the "Plan scale" facts on the live permit set: its plan viewports below the profile's minimum (the server's
// answer gives the profile and the minimum; none while it sets no minimum).
export function liveScaleFacts(
  objects: Objects | null,
  saved: ScaleFacts | undefined,
  set: SheetSetSummary | null,
  floors: readonly SheetFloor[],
): ScaleFacts | undefined {
  if (saved === undefined || set === null) return saved;
  const vps = set.sheets.flatMap((s) =>
    openSheetViewports(objects, set, s.number, floors).map((v) => ({ sheet: s.number, kind: v.kind, scale: v.scale })),
  );
  return { ...saved, below: belowMinimumScale(saved.minimum, vps) };
}

export type SheetsScreenDeps = {
  loadRenderer?: () => Promise<SheetRenderer>;
  newId?: () => string;
  // EZD-717: the pause between reads of the issue's PDF job.
  wait?: (ms: number) => Promise<void>;
  // EZD-717: the page's origin, for the PDF link Copy link copies.
  origin?: () => string;
  // EZD-614: the company's appliance rating defaults the load calc takes; by default read through `fetchFn`.
  applianceDefaults?: ApplianceDefaultsSource;
  // EZD-1119: the clock R1's signed render links are timed by (ms).
  now?: () => number;
  // EZD-3095: runs one hidden-line job; by default on the hidden-line worker.
  runHiddenLine?: RunHiddenLine;
};

// EZD-1119: how long a signed render link lasts (server/storage/objects.ts SIGNED_DOWNLOAD_SECONDS, 900 s).
const SIGNED_LINK_MS = 900_000;

const sheetsRenderer = lazyModule(() => import('../sheets'));

export type SheetsScreen = {
  // EZD-711: the project, for the Property appraiser import dialog.
  readonly projectId: string;
  get(): SheetsScreenState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  chooseSet(kind: SheetSetKind): void;
  open(number: string): void;
  setZoom(zoom: number | null): void;
  set(): SheetSetSummary | null;
  setModel(source: SheetsModelSource | null): void;
  setShown(shown: boolean): void;
  // EZD-703: one change to the open sheet's viewports; false when nothing was changed.
  editViewport(change: ViewportChange): boolean;
  // EZD-707: Add elevation: the wall joins the open sheet's elevations; false when nothing was changed.
  addElevation(wallId: string): boolean;
  // EZD-716: reads the issue checklist again.
  reloadChecklist(): Promise<void>;
  // EZD-2118 (AC-EZD-2118-3; Q-0765): reads the title block again (its code edition follows the permit date), leaving
  // the rest of the screen as it is; a failed read keeps the title block shown.
  reloadTitleBlock(): Promise<void>;
  // EZD-724: Dismiss on "All dimensions typed"; false when nothing was changed.
  dismissDimensions(): boolean;
  // EZD-724: whether the member may edit the model and holds the lock (an issue then dismisses through the model).
  setCanEdit(canEdit: boolean): void;
  // EZD-2181 (audit N15): the ceiling checks the RCP sheet colours by, from the project's Defaults (the editor's
  // Ceiling surface reads the same); the open RCP sheet is drawn again when they change.
  setRcpChecks(checks: SheetRcpChecks): void;
  // EZD-717: the outbox the issue drains first; null when there is none (a read-only screen).
  setSync(sync: SheetsSync | null): void;
  // EZD-3082: the Plan's layer eyes (the editor session's model layer store, editor/layers/model-layer-state.ts); each
  // time a member who may edit opens X-1, the layers on there are saved on the set as X-1's combination.
  setPlanLayers(layers: SheetsPlanLayers | null): void;
  // EZD-717: issues the permit set as the next revision (Issue Rev n).
  issue(): Promise<void>;
  // EZD-717: reads the issued revisions again.
  reloadIssue(): Promise<void>;
  // EZD-704: the sheet rail.
  setTool(tool: SheetTool): void;
  // EZD-2146 (S13 Rail: Symbol key "sets placement for the set: On every sheet / On cover only"; S13 Decision 8): the
  // open set's key placement as the model holds it, and writing it (Edit model, plus the lock); false when nothing
  // was changed. Rail: Viewport brings the left panel's viewport tool into view.
  keyPlacement(): KeyPlacement;
  setKeyPlacement(placement: KeyPlacement): boolean;
  // EZD-2175 (S13 Controls "Sheet size toggle 24x36 / 11x17 | Inspector | Sets PDF sheet size"; 03d sheet_set "the
  // permit set is always 24x36"): writes the open set's size (Edit model, plus the lock). The set's sheets are laid out
  // again at the new size (continuation sheets, the drawing). False when nothing was changed. EZD-3088a/b: either set
  // takes any of the three sizes (letter, 11x17, 24x36).
  setSheetSize(size: SheetSize): boolean;
  startViewportTool(): void;
  // EZD-3095: Add 3D line drawing opens its form (and reads the saved views); Cancel closes it; Place adds the saved
  // view's drawing to the open sheet as one viewport (Edit model, plus the lock, is the caller's check). False when
  // nothing was placed.
  startPlace3d(): void;
  cancelPlace3d(): void;
  place3d(savedView: string): boolean;
  // One note on the open sheet; false when nothing was placed.
  placeAnnotation(input: AnnotationInput): boolean;
  removeAnnotation(id: string): boolean;
  // EZD-718 (Q-0200): Remove cloud on an automatic cloud (hidden for the draft revision), or a manual one (removed);
  // and the note under the log's draft row. Both write the permit set (Edit model, plus the lock); false when nothing
  // was changed.
  removeCloud(id: string): boolean;
  setRevisionNote(text: string): boolean;
  selectAnnotation(id: string | null): void;
  // EZD-811: the detail an EZD-704 callout on the open sheet names (sheet-detail-open.ts), or null.
  detailFor(annotationId: string): string | null;
  // EZD-2035: the detail a section callout drawn on an elevation view (a model detail_callout) links to, or null.
  detailOfCallout(objectId: string): string | null;
  setPan(pan: { x: number; y: number }): void;
  openReview(run: boolean): void;
  closeReview(): void;
  dispose(): void;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
type SavedViewsList = SheetsScreenState['savedViews'];

export function createSheetsScreen(
  projectId: string,
  fetchFn: Fetch = fetch,
  deps: SheetsScreenDeps = {},
): SheetsScreen {
  let state: SheetsScreenState = {
    load: 'loading',
    sets: [],
    titleBlock: null,
    tileSignoff: null,
    notes: null,
    kind: 'permit',
    open: null,
    zoom: null,
    drawing: null,
    renders: 0,
    key: null,
    workArea: null,
    viewports: [],
    floors: [],
    elevationWalls: [],
    checklist: null,
    checklistLoad: 'loading',
    issue: {
      load: 'loading',
      revisions: [],
      nextRev: 0,
      canIssue: false,
      run: { kind: 'idle' },
      draft: [],
      versions: [],
      removed: [],
    },
    tool: 'select',
    annotations: [],
    selected: null,
    pan: { x: 0, y: 0 },
    review: null,
    empty: false,
    revision: NO_REVISION,
    canEditTitleBlock: false,
    viewportCalls: 0,
    views3d: null,
    savedViews: { status: 'idle', views: [] },
    place3d: false,
  };
  const listeners = new Set<() => void>();
  const update = (next: Partial<SheetsScreenState>) => {
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  const setOf = (kind: SheetSetKind) => state.sets.find((s) => s.kind === kind) ?? null;
  // EZD-703: the sets as loaded, before the live floors are applied; and the floors last applied.
  let loaded: SheetSetSummary[] = [];
  let floorsKey = '';
  const floorsOf = (): SheetFloor[] =>
    source === null ? [] : listFloors(source.getState().objects).map(({ id, name }) => ({ id, name }));
  // EZD-707: the model's cabinet schedule row count (for A4.0's continuation sheets); null with no model, when the
  // sets keep the server's sheets. Counted once per model.
  let counted: { objects: Objects; rows: number } | null = null;
  const scheduleRows = (): number | null => {
    if (source === null) return null;
    const objects = source.getState().objects;
    if (counted === null || counted.objects !== objects) {
      const stored = [...objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }));
      counted = { objects, rows: scheduleRowsOf(stored).length };
    }
    return counted.rows;
  };
  // EZD-720: the model's countertop piece count (for the client set's countertop sheets); null with no model.
  let pieceCount: { objects: Objects; count: number } | null = null;
  const countertopPieces = (): number | null => {
    if (source === null) return null;
    const objects = source.getState().objects;
    if (pieceCount === null || pieceCount.objects !== objects) {
      let count = 0;
      for (const v of objects.values()) if (v.type === 'countertop_piece') count++;
      pieceCount = { objects, count };
    }
    return pieceCount.count;
  };
  // EZD-810: the sheets the model's placed details name (A5.0's continuations join the permit set); null with no model.
  let detailSheetsOf: { objects: Objects; sheets: string[] } | null = null;
  const detailSheets = (): string[] | null => {
    if (source === null) return null;
    const objects = source.getState().objects;
    if (detailSheetsOf === null || detailSheetsOf.objects !== objects)
      detailSheetsOf = { objects, sheets: placedDetailSheets(objects.values()) };
    return detailSheetsOf.sheets;
  };
  // EZD-738: what the live model holds of each trade (for the permit set's trade sheets); null with no model.
  let factsOf: { objects: Objects; facts: TradeFacts } | null = null;
  const liveTradeFacts = (): TradeFacts | null => {
    if (source === null) return null;
    const objects = source.getState().objects;
    if (factsOf === null || factsOf.objects !== objects) factsOf = { objects, facts: tradeFacts(factObjectsOf(objects)) };
    return factsOf.facts;
  };
  // EZD-2175: each set's size as the live model holds it (the loaded set's while there is no model), so a size
  // written from the inspector lays the set out again before it is saved.
  let sizesOf: { objects: Objects; sizes: Partial<Record<SheetSetKind, SheetSize | null>> } | null = null;
  const liveSize = (s: SheetSetSummary): SheetSize => {
    if (source === null) return s.size;
    const objects = source.getState().objects;
    if (sizesOf === null || sizesOf.objects !== objects) sizesOf = { objects, sizes: {} };
    let size = sizesOf.sizes[s.kind];
    if (size === undefined) {
      size = liveSheetSet(objects, s.kind)?.data.size ?? null;
      sizesOf.sizes[s.kind] = size;
    }
    return size ?? s.size;
  };
  const withFloors = (sets: SheetSetSummary[], floors: SheetFloor[]) => {
    const rows = scheduleRows();
    const pieces = countertopPieces();
    const facts = liveTradeFacts();
    return sets.map((loadedSet) => {
      const s = { ...loadedSet, size: liveSize(loadedSet) };
      const floored = withFloorSheets(s.sheets, floors);
      // With no model the server's trade sheets stay.
      const sheets = facts === null ? floored : withTradeSheets(floored, s.kind, facts, floors);
      const scheduled = rows === null ? sheets : withScheduleSheets(sheets, s.size, rows);
      // With no model the server's countertop sheets stay (the permit set's are dropped all the same).
      const counted =
        pieces ?? (s.kind === 'client' && s.sheets.some((x) => isCountertopSheet(x.number)) ? 1 : 0);
      const countered = withCountertopSheets(scheduled, s.kind, counted);
      // EZD-810: with no model the server's detail sheets stay.
      const placed = detailSheets();
      const detailed = placed === null ? countered : withDetailSheets(countered, s.kind, placed);
      // EZD-1119: R1.0's continuation sheets (R1.1 ...) once its rows and renders are read.
      const finish = finishView();
      return {
        ...s,
        sheets:
          finish === null
            ? detailed
            : finish.pages(detailed, s.size),
      };
    });
  };
  // The sets with the model's floors; the open sheet stays when it is still in the set.
  const refreshFloors = () => {
    if (state.load !== 'ready' || source === null) return;
    const floors = floorsOf();
    const finish = finishView();
    const key = JSON.stringify([
      floors,
      loaded.map((s) => liveSize(s)),
      scheduleRows(),
      countertopPieces(),
      liveTradeFacts(),
      detailSheets(),
      // EZD-3136: the rows themselves, since a longer material wraps onto more lines and can add an R-1 page.
      finish === null ? null : [finish.rows, finish.renders.length],
    ]);
    if (key === floorsKey) return;
    floorsKey = key;
    const sets = withFloors(loaded, floors);
    const set = sets.find((x) => x.kind === state.kind);
    const keep = set?.sheets.some((x) => x.number === state.open) ?? false;
    update({ sets, floors, open: keep ? state.open : (set?.sheets[0]?.number ?? null) });
  };
  const firstOf = (kind: SheetSetKind) => setOf(kind)?.sheets[0]?.number ?? null;

  const loadRenderer =
    deps.loadRenderer ?? (() => sheetsRenderer.load().then((m) => m.createSheetRenderer()));
  let renderer: Promise<SheetRenderer> | null = null;
  let source: SheetsModelSource | null = null;
  let shown = false;
  let unwatch: (() => void) | null = null;
  const newId = deps.newId ?? (() => crypto.randomUUID());
  // What the last render asked for; the same model, sheet, size and viewports are not drawn again.
  let drawn: {
    objects: Objects;
    sheet: string;
    size: SheetSize;
    vps: string;
    removed: readonly StoredObject[];
    // EZD-1119: R1's rows and renders as drawn ('' on any other sheet).
    finish: string;
    // EZD-3082: X-1's saved layer combination as drawn ('' on any other sheet).
    custom: string;
  } | null = null;
  // EZD-1975: the latest model found to draw the same as `drawn.objects`, so it is compared once.
  let same: Objects | null = null;
  // EZD-3095: the 3D drawings' runner (made on the first job), and what they were last asked for.
  let hiddenLine: { run: RunHiddenLine; dispose(): void } | null = null;
  const run3d: RunHiddenLine = (input) => {
    if (deps.runHiddenLine !== undefined) return deps.runHiddenLine(input);
    hiddenLine ??= createHiddenLineRunner();
    return hiddenLine.run(input);
  };
  let asked3d: { objects: Objects; sheet: string; size: SheetSize; vps: string; views: SavedViewsList } | null = null;
  let busy3d = false;
  let viewsRead = 0;
  const loadSavedViews = async () => {
    const n = ++viewsRead;
    if (state.savedViews.status !== 'ready') update({ savedViews: { ...state.savedViews, status: 'loading' } });
    let views: SavedViewRef[] | null = null;
    try {
      const res = await fetchFn(`/api/projects/${encodeURIComponent(projectId)}/camera-views`, { cache: 'no-store' });
      views = res.ok ? readSavedViews(await res.json()) : null;
    } catch {
      views = null;
    }
    if (n !== viewsRead || disposed) return;
    if (views === null) {
      if (state.savedViews.status !== 'ready') update({ savedViews: { status: 'failed', views: [] } });
    } else if (state.savedViews.status !== 'ready' || JSON.stringify(views) !== JSON.stringify(state.savedViews.views))
      update({ savedViews: { status: 'ready', views } });
    refresh();
  };
  const refresh3d = () => {
    if (!shown || source === null || state.load !== 'ready') return;
    const set = setOf(state.kind);
    const sheet = state.open;
    const has3d = state.viewports.some((v) => v.kind === '3d');
    if (set === null || sheet === null || !has3d) {
      asked3d = null;
      if (state.views3d !== null) update({ views3d: null });
      return;
    }
    if (state.savedViews.status === 'idle') {
      void loadSavedViews();
      return;
    }
    if (state.savedViews.status === 'loading' || busy3d) return;
    const now = {
      objects: source.getState().objects,
      sheet,
      size: set.size,
      vps: vpKey,
      views: state.savedViews,
    };
    if (
      asked3d !== null &&
      asked3d.sheet === now.sheet &&
      asked3d.size === now.size &&
      asked3d.vps === now.vps &&
      asked3d.views === now.views &&
      (asked3d.objects === now.objects || sameDrawing(asked3d.objects, now.objects))
    )
      return;
    asked3d = now;
    busy3d = true;
    const viewports = state.viewports;
    void sheetsRenderer
      .load()
      .then((m) =>
        sheet3dDrawings({
          objects: now.objects,
          areas: m.sheetViewportAreas({ objects: now.objects, size: now.size, viewports, sheet: now.sheet }),
          viewports,
      views: now.views.views,
          known: now.views.status === 'ready',
          run: run3d,
        }),
      )
      .then(
      (items) => {
        busy3d = false;
        if (disposed) return;
        if (asked3d === now) update({ views3d: { sheet: now.sheet, size: now.size, items } });
        refresh();
      },
      () => {
        busy3d = false;
        if (asked3d === now) asked3d = null;
      },
    );
  };

  // EZD-2176: the company's abbreviations (GET /api/projects/[id]/notes `abbreviations`); none until loaded.
  let abbreviations: readonly Abbreviation[] = [];
  // EZD-706: the key is worked out again only when the model, set, placement or open sheet changed.
  // EZD-2176: and when the company's abbreviations or the cover's notes (both read at load) changed.
  let keyed: {
    objects: Objects;
    set: SheetSetSummary;
    sheet: string;
    abbreviations: readonly Abbreviation[];
    notes: SetNotes | null;
    shownIds: readonly string[] | undefined;
  } | null = null;
  // EZD-3087: the object ids of the open sheet's last drawing (SheetSvg.shown), so a discipline sheet's key lists and
  // counts what its own drawing holds (sheet-key.ts).
  let drawnIds: { sheet: string; ids: readonly string[] } | null = null;
  const refreshKey = () => {
    if (!shown || source === null || state.load !== 'ready') return;
    const set = setOf(state.kind);
    const sheet = state.open;
    if (set === null || sheet === null) {
      keyed = null;
      if (state.key !== null) update({ key: null });
      return;
    }
    const objects = source.getState().objects;
    const shownIds = drawnIds !== null && drawnIds.sheet === sheet ? drawnIds.ids : undefined;
    if (
      keyed !== null &&
      keyed.objects === objects &&
      keyed.set === set &&
      keyed.sheet === sheet &&
      keyed.abbreviations === abbreviations &&
      keyed.notes === state.notes &&
      keyed.shownIds === shownIds
    )
      return;
    keyed = { objects, set, sheet, abbreviations, notes: state.notes, shownIds };
    // EZD-2176: the key's ABBREVIATIONS list reads the set's sheet notes, the cover's notes and the company's list.
    const key = sheetSymbolKey(set, sheet, objects, {
      abbreviations,
      annotations: setAnnotations(objects, set),
      notes: state.notes,
      ...(shownIds === undefined ? {} : { drawn: shownIds }),
    });
    update({ key: key === null ? null : { kind: set.kind, sheet, key } });
  };

  // EZD-619: the work-area plan, worked out again only when the model changed while the cover is open.
  let areaFor: Objects | null = null;
  const refreshWorkArea = () => {
    if (!shown || source === null || state.load !== 'ready' || state.open !== COVER_SHEET) {
      areaFor = null;
      if (state.workArea !== null) update({ workArea: null });
      return;
    }
    const objects = source.getState().objects;
    if (areaFor === objects) return;
    areaFor = objects;
    const parsed: ModelObject[] = [];
    for (const [id, v] of objects) {
      const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
      if (r.ok) parsed.push(r.object);
    }
    const next = workAreaPlan({ objects: parsed });
    if (JSON.stringify(next) !== JSON.stringify(state.workArea)) update({ workArea: next });
  };

  // EZD-703: the open sheet's viewports from the model (or the loaded set while there is no model).
  let vpKey = '[]';
  const refreshViewports = () => {
    if (state.load !== 'ready') return;
    const set = setOf(state.kind);
    const sheet = state.open;
    const vps =
      set === null || sheet === null
        ? []
        : openSheetViewports(source === null ? null : source.getState().objects, set, sheet, state.floors);
    const key = JSON.stringify(vps);
    refreshElevationWalls(vps);
    if (key === vpKey) return;
    vpKey = key;
    update({ viewports: vps });
  };

  // EZD-704: the open sheet's notes from the live set; a picked note that is gone is let go.
  let notesKey = '[]';
  const refreshAnnotations = () => {
    if (state.load !== 'ready') return;
    const set = setOf(state.kind);
    const sheet = state.open;
    const list =
      set === null || sheet === null || source === null
        ? []
        : sheetAnnotations({ annotations: setAnnotations(source.getState().objects, set) }, sheet);
    const key = JSON.stringify(list);
    if (key === notesKey) return;
    notesKey = key;
    const selected = state.selected !== null && list.some((a) => a.id === state.selected) ? state.selected : null;
    update({ annotations: list, selected });
  };

  // EZD-707: worked out again only when the model or the open sheet's first elevation viewport changed.
  let wallsFor: { objects: Objects; vp: string } | null = null;
  const refreshElevationWalls = (vps: readonly SheetViewport[]) => {
    const vp = vps.find((v) => v.kind === 'elevation');
    // EZD-3081: K-2 draws the faces that host cabinets and no added wall, so Add elevation offers none there.
    if (source === null || vp === undefined || vp.sheet === CABINET_ELEVATIONS_SHEET) {
      wallsFor = null;
      if (state.elevationWalls.length > 0) update({ elevationWalls: [] });
      return;
    }
    const objects = source.getState().objects;
    const vpKeyNow = JSON.stringify([vp.level, vp.view, vp.walls ?? []]);
    if (wallsFor !== null && wallsFor.objects === objects && wallsFor.vp === vpKeyNow) return;
    wallsFor = { objects, vp: vpKeyNow };
    const level = resolveOpenFloor(objects, vp.level);
    const parsed: ModelObject[] = [];
    if (level !== null)
      for (const [id, v] of objects) {
        const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
        if (r.ok) parsed.push(r.object);
      }
    const next = level === null ? [] : addableWalls(parsed, level, vp.walls ?? []);
    if (JSON.stringify(next) !== JSON.stringify(state.elevationWalls)) update({ elevationWalls: next });
  };

  // EZD-716: the latest read wins; an older answer landing after it is dropped. The facts read, and the model the
  // load calc was last worked out for.
  let checklistRead = 0;
  let facts: { facts: ProjectIssueFacts; checklist: IssueChecklist } | null = null;
  let calcFor: Objects | null = null;
  // EZD-724: the drawn-only dimensions an issue from this screen acknowledged.
  const issuedDimensions = new Set<string>();
  const refreshChecklist = (force = false) => {
    if (facts === null) return;
    if (source === null) {
      if (force) update({ checklist: facts.checklist, checklistLoad: 'ready' });
      return;
    }
    const objects = source.getState().objects;
    if (!force && objects === calcFor) return;
    calcFor = objects;
    const next = issueChecklist({
      ...facts.facts,
      loadCalc: liveLoadCalc(objects, facts.facts.edition, applianceDefaults.get()),
      dimensions: liveDimensionFacts(objects, facts.facts.dimensions, issuedDimensions),
      scale: liveScaleFacts(objects, facts.facts.scale, setOf('permit'), state.floors),
    });
    if (force || JSON.stringify(next) !== JSON.stringify(state.checklist))
      update({ checklist: next, checklistLoad: 'ready' });
  };
  // EZD-614 (AC-EZD-614-1): the appliance rating defaults are read with the checklist; a later change works the
  // load calc row out again.
  // EZD-1602 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults"; Settled "Pointers
  // owed to EZD-1602" (b)): read with the catalog items' ratings, so the checklist's load calc and the one stored
  // with the issued set rate a fixture placed from the catalog from its item, as the editor does.
  const applianceDefaults =
    deps.applianceDefaults ?? createApplianceDefaults(fetchFn, createCatalogSpecs(fetchFn));
  const unwatchDefaults = applianceDefaults.subscribe(() => refreshChecklist(true));
  const reloadChecklist = async () => {
    const n = ++checklistRead;
    if (state.checklist === null) update({ checklistLoad: 'loading' });
    try {
      const [res] = await Promise.all([
        fetchFn(`/api/projects/${projectId}/code-check?checklist=1`, { cache: 'no-store' }),
        applianceDefaults.load(),
      ]);
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as Partial<{ facts: ProjectIssueFacts; checklist: IssueChecklist }>;
      if (typeof body.facts !== 'object' || body.facts === null || typeof body.checklist !== 'object')
        throw new Error('bad_answer');
      if (n !== checklistRead) return;
      facts = { facts: body.facts, checklist: body.checklist as IssueChecklist };
      refreshChecklist(true);
    } catch {
      if (n === checklistRead) update({ checklistLoad: 'failed' });
    }
  };

  // One render at a time: a change while one is drawing is drawn when it ends.
  // EZD-717: the issued revisions and the Issue button.
  let issueRead = 0;
  let sync: SheetsSync | null = null;
  let unwatchSync: (() => void) | null = null;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const origin = deps.origin ?? (() => (typeof location === 'undefined' ? '' : location.origin));
  const setIssue = (next: Partial<IssueState>) => update({ issue: { ...state.issue, ...next } });
  const setRun = (run: IssueRun) => setIssue({ run });
  let titleBlockRead = 0;
  const reloadTitleBlock = async () => {
    const n = ++titleBlockRead;
    try {
      const res = await fetchFn(`/api/projects/${projectId}/sheet-sets`, { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as { titleBlock?: ProjectTitleBlock | null };
      if (n !== titleBlockRead || body.titleBlock === undefined) return;
      update({ titleBlock: body.titleBlock });
    } catch {
      /* offline or refused: the title block shown stays */
    }
  };
  const reloadIssue = async () => {
    const n = ++issueRead;
    try {
      const res = await fetchFn(`/api/projects/${projectId}/issue`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as Partial<{
        revisions: IssuedRevision[];
        nextRev: number;
        canIssue: boolean;
        draft: unknown;
        versions: unknown;
        removed: unknown;
      }>;
      if (!Array.isArray(body.revisions) || typeof body.nextRev !== 'number')
        throw new Error('bad_answer');
      if (n !== issueRead) return;
      // The sheet is drawn again only when the removed objects change (the redraw guard compares the array itself),
      // so an answer with the same removed objects keeps the array it had: a read after a save or a re-show that
      // changes nothing draws nothing (EZD-1975).
      const removedRead = Array.isArray(body.removed) ? body.removed.filter(isStoredObject) : [];
      const removed =
        JSON.stringify(removedRead) === JSON.stringify(state.issue.removed)
          ? state.issue.removed
          : removedRead;
      setIssue({
        load: 'ready',
        revisions: body.revisions,
        nextRev: body.nextRev,
        canIssue: body.canIssue === true,
        draft: Array.isArray(body.draft)
          ? body.draft.filter((d): d is string => typeof d === 'string')
          : [],
        versions: Array.isArray(body.versions) ? body.versions.filter(isClientVersion) : [],
        removed,
      });
      refresh();
    } catch {
      if (n === issueRead) setIssue({ load: 'failed' });
    }
  };
  const pdfLink = (rev: number) => `${origin()}/api/projects/${projectId}/issue?rev=${rev}&download=1`;
  type PdfAnswer = { status?: string; progress?: number; file?: { name: string } | null };
  const readPdf = async (rev: number): Promise<PdfAnswer | null> => {
    try {
      const res = await fetchFn(`/api/projects/${projectId}/issue?rev=${rev}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return ((await res.json()) as { pdf?: PdfAnswer }).pdf ?? null;
    } catch {
      return null;
    }
  };
  const followPdf = async (rev: number) => {
    for (;;) {
      const pdf = await readPdf(rev);
      const run = state.issue.run;
      if (disposed || (run.kind !== 'generating' && run.kind !== 'issuing') || ('rev' in run && run.rev !== rev)) return;
      if (pdf?.status === 'done') {
        setRun({ kind: 'done', rev, file: pdf.file ? { name: pdf.file.name, link: pdfLink(rev) } : null });
        return;
      }
      if (pdf === null || pdf.status === 'failed' || pdf.status === 'none') {
        setRun({ kind: 'pdf_failed', rev });
        return;
      }
      setRun({ kind: 'generating', rev, percent: Math.max(0, Math.min(100, Math.round(pdf.progress ?? 0))) });
      await wait(2000);
    }
  };
  let issuing = false;
  let disposed = false;
  let canEdit = false;
  const issue = async () => {
    if (issuing) return;
    const run = state.issue.run;
    if (run.kind === 'issuing' || run.kind === 'generating') return;
    // EZD-722 (S13 States "Offline: Issue disabled"): no issue without a connection.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    issuing = true;
    const rev = state.issue.nextRev;
    try {
      setRun({ kind: 'issuing', rev });
      // EZD-724 ("clears when the set is issued"): saved by the drain below, so Rev N holds it.
      if (canEdit && state.checklist?.blocked === false) screen.dismissDimensions();
      if (sync !== null) {
        await sync.flush();
        const status = sync.getState().status;
        if (status !== 'idle' && status !== 'saved') {
          setRun({ kind: 'unsaved' });
          return;
        }
      }
      const permit = setOf('permit');
      const objects = source?.getState().objects ?? null;
      const edition = facts?.facts.edition ?? null;
      const electrical =
        objects !== null && edition !== null && permit?.sheets.some((x) => x.number === LOAD_CALC_SHEET)
          ? liveElectricalCalc(objects, edition, await applianceDefaults.load())
          : null;
      let res: Response;
      try {
        res = await fetchFn(`/api/projects/${projectId}/issue`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // EZD-736: Issue is pressed only once the responsibility box is ticked (IssueFooter).
          body: JSON.stringify(electrical === null ? { acknowledged: true } : { acknowledged: true, electrical }),
        });
      } catch {
        setRun({ kind: 'failed' });
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        revNo?: number;
        jobId?: string | null;
        gates?: string[];
        dimensionsAcknowledged?: unknown;
      } | null;
      if (res.status === 409 && Array.isArray(body?.gates)) {
        setRun({ kind: 'blocked', gates: body.gates });
        void reloadChecklist();
        return;
      }
      if (res.status !== 201 || typeof body?.revNo !== 'number') {
        setRun({ kind: 'failed' });
        return;
      }
      const issued = body.revNo;
      if (Array.isArray(body.dimensionsAcknowledged)) {
        for (const d of body.dimensionsAcknowledged) if (typeof d === 'string') issuedDimensions.add(d);
        refreshChecklist(true);
      }
      setRun(body.jobId ? { kind: 'generating', rev: issued, percent: 0 } : { kind: 'pdf_failed', rev: issued });
      void reloadIssue();
      void screen.load();
      if (body.jobId) await followPdf(issued);
    } finally {
      issuing = false;
    }
  };

  // EZD-720: the names the countertop sheets print, read once; null until read (or while the read is out).
  let names: CountertopSheetNames | null = null;
  let namesAsked = false;
  // EZD-2181: the RCP sheet's ceiling checks; null until the page hands them over (the default checks).
  let rcpChecks: SheetRcpChecks | null = null;
  const readJson = async <T,>(url: string): Promise<T | null> => {
    try {
      const res = await fetchFn(url, { cache: 'no-store', credentials: 'same-origin' });
      return res.status === 200 ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  };
  const loadNames = async () => {
    namesAsked = true;
    const [catalog, profiles, offers] = await Promise.all([
      // EZD-1606: the company library and this project's own items (the plain list holds no project's items).
      readJson<{ items?: { id: string; name: string }[] }>(`/api/catalog?project=${encodeURIComponent(projectId)}`),
      readJson<{ profiles?: { id: string; key: string; name: string }[] }>('/api/edge-profiles'),
      readJson<{ offers?: { pieceId: string; status: string; choices: { profileId: string }[] }[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/edge-offer`,
      ),
    ]);
    names = {
      materials: (catalog?.items ?? []).map(({ id, name }) => ({ id, name })),
      profiles: (profiles?.profiles ?? []).map(({ id, key, name }) => ({ id, key, name })),
      open: (offers?.offers ?? [])
        .filter((o) => o.status === 'open')
        .map((o) => ({ pieceId: o.pieceId, profileIds: o.choices.map((c) => c.profileId) })),
    };
    // Drawn again with the names.
    drawn = null;
    same = null;
    refresh();
  };

  // EZD-3083: the linked catalog items' plan symbols, read once per set of linked ids; null until read.
  let planSymbols: SheetPlanSymbols | null = null;
  let symbolsAsked: string | null = null;
  let symbolsFor: { objects: Objects; ids: string } | null = null;
  const linkedIds = (objects: Objects): string => {
    if (symbolsFor !== null && symbolsFor.objects === objects) return symbolsFor.ids;
    const ids = new Set<string>();
    for (const [, v] of objects) {
      if (v.type !== 'fixture' && v.type !== 'cabinet_box') continue;
      const id = (v.data as { attributes?: { catalogItemId?: unknown } } | null)?.attributes?.catalogItemId;
      if (typeof id === 'string' && id.length > 0) ids.add(id.toLowerCase());
    }
    symbolsFor = { objects, ids: [...ids].sort().join(',') };
    return symbolsFor.ids;
  };
  const loadSymbols = async (ids: string) => {
    symbolsAsked = ids;
    const read = await Promise.all(
      ids
        .split(',')
        .map(async (id) => [id, await readJson<{ item?: { planSymbols?: unknown } }>(`/api/catalog/${encodeURIComponent(id)}`)] as const),
    );
    if (symbolsAsked !== ids) return;
    const next: Record<string, NonNullable<ReturnType<typeof viewDataOf>['planSymbols']>> = {};
    for (const [id, body] of read) {
      const symbols = viewDataOf({
        shape: null,
        plan_symbols: body?.item?.planSymbols,
        elevation_symbol: null,
        mounting_height: null,
        discipline: null,
        layer: null,
      }).planSymbols;
      if (symbols !== null) next[id] = symbols;
    }
    planSymbols = next;
    // Drawn again with the symbols.
    drawn = null;
    same = null;
    refresh();
  };
  const refreshSymbols = () => {
    if (source === null || !shown) return;
    const ids = linkedIds(source.getState().objects);
    if (ids === symbolsAsked) return;
    if (ids === '') {
      symbolsAsked = ids;
      planSymbols = null;
      return;
    }
    void loadSymbols(ids);
  };

  // EZD-1119: R1.0's finish schedule and renders. The model's finishes (lib/sheets/finish-schedule.ts) are worked out
  // once per model while the screen shows; the selections they name (EZD-3136: the filled slots' selections, material
  // and spec only) and the client-ready renders (with signed links to their 1600 px copies) are read from
  // GET /api/projects/[id]/finish-renders when the named selections change.
  type RenderWithUrl = SheetRender & { url: string | null };
  const storedOf = (objects: Objects): StoredObject[] =>
    [...objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }));
  let finishRefs: { objects: Objects; refs: FinishRef[]; ids: string } | null = null;
  type FinishRead = { ids: string; items: FinishSelection[]; renders: RenderWithUrl[] };
  let finishRead: FinishRead | null = null;
  let finishAsked: string | null = null;
  let finishReadAt = 0;
  let finishBusy = false;
  const clock = deps.now ?? (() => Date.now());
  let finishOf: { refs: FinishRef[]; read: FinishRead; rows: FinishScheduleRow[] } | null = null;
  const refsNow = (): typeof finishRefs => {
    const fs = finishSchedule.peek();
    if (source === null || !shown || fs === undefined) return finishRefs;
    const objects = source.getState().objects;
    if (finishRefs === null || finishRefs.objects !== objects) {
      const refs = fs.finishScheduleRefs(fs.parsedObjects(storedOf(objects)));
      finishRefs = { objects, refs, ids: fs.finishSelectionIds(refs).join(',') };
    }
    return finishRefs;
  };
  type FinishView = {
    rows: FinishScheduleRow[];
    renders: RenderWithUrl[];
    // The set's sheets with R1's continuation sheets.
    pages: (sheets: readonly Sheet[], size: SheetSize) => Sheet[];
  };
  const finishView = (): FinishView | null => {
    const now = refsNow();
    const fs = finishSchedule.peek();
    if (now === null || finishRead === null || fs === undefined) return null;
    const read = finishRead;
    let of = finishOf;
    if (of === null || of.refs !== now.refs || of.read !== read) {
      of = { refs: now.refs, read, rows: fs.finishScheduleRows(now.refs, read.items) };
      finishOf = of;
    }
    const rows = of.rows;
    return {
      rows,
      renders: read.renders,
      pages: (sheets, size) => fs.withFinishRendersSheets(sheets, size, rows, read.renders.length),
    };
  };
  const loadFinish = async (ids: string) => {
    finishAsked = ids;
    finishBusy = true;
    const body = await readJson<{ items?: FinishSelection[]; renders?: RenderWithUrl[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/finish-renders${ids === '' ? '' : `?items=${ids}`}`,
    );
    // A failed read is asked again when the model's finishes change or Sheets is shown again.
    if (finishAsked !== ids || body === null) {
      if (finishAsked === ids) finishBusy = false;
      return;
    }
    finishRead = { ids, items: body.items ?? [], renders: body.renders ?? [] };
    finishReadAt = clock();
    finishBusy = false;
    // Only an open R1 sheet is drawn again.
    if (state.open !== null && isFinishRendersSheet(state.open)) {
      drawn = null;
      same = null;
    }
    refresh();
  };
  const refreshFinish = () => {
    if (!shown || state.load !== 'ready') return;
    if (finishSchedule.peek() === undefined) {
      void finishSchedule.load().then(refresh, () => {});
      return;
    }
    const now = refsNow();
    if (now === null) return;
    // The signed links last SIGNED_LINK_MS; an open R1 sheet reads them again a minute before they run out.
    const stale =
      finishRead !== null &&
      state.open !== null &&
      isFinishRendersSheet(state.open) &&
      clock() - finishReadAt > SIGNED_LINK_MS - 60_000;
    if (finishAsked === now.ids && (!stale || finishBusy)) return;
    void loadFinish(now.ids);
  };

  // EZD-722: worked out once per model.
  let emptyFor: Objects | null = null;
  const refreshEmpty = () => {
    if (source === null) {
      emptyFor = null;
      if (state.empty) update({ empty: false });
      return;
    }
    const objects = source.getState().objects;
    if (objects === emptyFor) return;
    emptyFor = objects;
    let empty = true;
    for (const v of objects.values())
      if (v.type === 'wall' || v.type === 'room') {
        empty = false;
        break;
      }
    if (empty !== state.empty) update({ empty });
  };

  // EZD-718: the draft revision's clouds on the open permit sheet, the sheets carrying one and the draft row's note.
  let revisionKey = JSON.stringify(NO_REVISION);
  const refreshRevision = () => {
    const iss = state.issue;
    const rev = iss.load === 'ready' && iss.revisions.length > 0 ? iss.nextRev : null;
    const permit = setOf('permit');
    const objects = source === null ? null : source.getState().objects;
    const data = permit === null ? null : readSetData(objects, permit);
    const hidden = rev === null ? new Set<string>() : hiddenCloudIds(data, rev);
    const sheet = state.open;
    const clouds =
      state.kind !== 'permit' || permit === null || sheet === null
        ? []
        : sheetClouds({
            markup:
              state.drawing !== null &&
              state.drawing.sheet === sheet &&
              state.drawing.size === permit.size
                ? state.drawing.markup
                : null,
            size: permit.size,
            viewportCount: state.viewports.length,
            annotations: (data?.annotations ?? []).filter((a) => a.sheet === sheet),
            draft: iss.draft,
            hidden,
            rev,
          });
    // A removed object marks the sheets it was on.
    const known = new Map(objects ?? []);
    const removedIds = new Set(iss.removed.map((o) => o.id.toLowerCase()));
    const floorCount = state.floors.length;
    for (const o of iss.removed)
      if (!known.has(o.id))
        known.set(o.id, {
          type: o.type,
          schemaVersion: o.schema_version,
          data: o.data as Record<string, unknown>,
        });
    const sheetsOf = (draft: readonly string[], n: number | null, h: ReadonlySet<string>) =>
      permit === null || data === null
        ? []
        : cloudedSheets({
            sheets: permit.sheets.map((x) => x.number),
            viewportsOf: (sh) => openSheetViewports(objects, permit, sh, state.floors),
            objects: known,
            lowest: state.floors[0]?.id ?? null,
            annotations: data.annotations ?? [],
            draft,
            hidden: h,
            rev: n,
            removed: removedIds,
            // EZD-3082: X-1 draws no removed object (lazy/custom-sheet), so it places no cloud for one.
            placesRemoved: (sh) =>
              !isRcpSheet(sh) &&
              !isElectricalSheet(sh) &&
              tradeLayoutFloor(sh, floorCount) === null &&
              sh !== CUSTOM_SHEET,
          });
    const sentSheets: Record<number, string[]> = {};
    for (const r of iss.revisions)
      if (r.revNo >= 1 && (r.description ?? '').trim() === '')
        sentSheets[r.revNo] = sheetsOf(
          r.deltaObjectIds ?? [],
          r.revNo,
          hiddenCloudIds(data, r.revNo),
        );
    const next: RevisionView = {
      rev,
      clouds,
      sheets: sheetsOf(iss.draft, rev, hidden),
      note: rev === null ? '' : revisionNoteFor(data, rev),
      sentSheets,
    };
    const key = JSON.stringify(next);
    if (key === revisionKey) return;
    revisionKey = key;
    update({ revision: next });
  };

  let busy = false;
  const refresh = () => {
    refreshEmpty();
    refreshFinish();
    refreshSymbols();
    refreshFloors();
    refreshChecklist();
    refreshKey();
    refreshWorkArea();
    if (shown) refreshViewports();
    if (shown) refreshAnnotations();
    refreshRevision();
    refresh3d();
    if (busy || !shown || source === null || state.load !== 'ready') return;
    const set = setOf(state.kind);
    const sheet = set?.sheets.find((s) => s.number === state.open) ?? null;
    if (set === null || sheet === null) return;
    // EZD-708b: an electrical sheet always draws, for its EC note, as the PDF prints it (R7).
    const countertop = isCountertopSheet(sheet.number);
    // EZD-2181: an RCP sheet's fixture schedule prints the linked catalog items' names, read with the same list.
    const rcpSheet = isRcpSheet(sheet.number);
    if ((countertop || rcpSheet) && !namesAsked) void loadNames();
    // EZD-738: the riser sheet always draws, from the model, as the PDF prints it.
    const floorCount = listFloors(source.getState().objects).length;
    const tradeTable = isRiserSheet(sheet.number, floorCount);
    // EZD-810: a sheet a detail is placed on draws its details.
    const details = detailSheets()?.includes(sheet.number) === true;
    // EZD-1119: R1.0 and its continuations draw the finish schedule and renders once they are read.
    const finish = isFinishRendersSheet(sheet.number) ? finishView() : null;
    if (
      !details &&
      finish === null &&
      !sheetDrawsModel(state.viewports) &&
      schedulePage(sheet.number) === null &&
      !isElectricalSheet(sheet.number) &&
      !countertop &&
      !tradeTable
    ) {
      // No plan or elevation viewport left on the open sheet: its old drawing goes.
      drawn = null;
      drawnIds = null;
      same = null;
      if (state.drawing !== null && state.drawing.sheet === sheet.number) update({ drawing: null });
      return;
    }
    const viewports = state.viewports;
    // EZD-718: on the permit set, where the draft's removed objects were (for their clouds).
    const removed = set.kind === 'permit' ? state.issue.removed : NO_REMOVED;
    // EZD-3082: X-1 draws the set's saved combination, never the Plan's eyes (a viewer sees what was saved).
    const customLayers =
      sheet.number === CUSTOM_SHEET ? readSetData(source.getState().objects, set).customLayers : undefined;
    const asked = {
      objects: source.getState().objects,
      sheet: sheet.number,
      size: set.size,
      vps: vpKey,
      removed,
      finish: finish === null ? '' : JSON.stringify([finish.rows, finish.renders]),
      custom: sheet.number === CUSTOM_SHEET ? JSON.stringify(customLayers ?? null) : '',
    };
    if (
      drawn !== null &&
      drawn.sheet === asked.sheet &&
      drawn.size === asked.size &&
      drawn.vps === asked.vps &&
      drawn.removed === asked.removed &&
      drawn.finish === asked.finish &&
      drawn.custom === asked.custom
    ) {
      if (drawn.objects === asked.objects || same === asked.objects) return;
      if (sameDrawing(drawn.objects, asked.objects)) {
        same = asked.objects;
        return;
      }
    }
    drawn = asked;
    same = null;
    busy = true;
    update({ renders: state.renders + 1 });
    renderer ??= loadRenderer();
    renderer
      .then((r) =>
        r.render({
          objects: asked.objects,
          size: asked.size,
          viewports,
          sheet: asked.sheet,
          ...(countertop ? { names: names ?? NO_COUNTERTOP_NAMES } : {}),
          ...(rcpSheet && rcpChecks !== null ? { rcpChecks } : {}),
          ...(rcpSheet && names !== null
            ? { catalog: Object.fromEntries(names.materials.map((m) => [m.id, m.name])) }
            : {}),
          ...(finish === null ? {} : { finish: { rows: finish.rows, renders: finish.renders } }),
          ...(removed.length > 0 ? { removed } : {}),
          ...(planSymbols === null || Object.keys(planSymbols).length === 0 ? {} : { planSymbols }),
          ...(customLayers === undefined ? {} : { customLayers }),
        }),
      )
      .then(
        (svg) => {
          busy = false;
          if (drawn === asked) drawnIds = svg === null ? null : { sheet: asked.sheet, ids: svg.shown };
          if (drawn === asked)
            update({
              drawing: svg === null ? null : { sheet: asked.sheet, size: asked.size, markup: svg.markup },
            });
          // EZD-3089: a default plan viewport shows the scale its drawing was fitted at (status bar, title block,
          // viewport tool), while the open sheet's viewports are still the ones drawn.
          const fitted = svg?.viewportScales;
          if (drawn === asked && fitted !== undefined && vpKey === asked.vps) {
            const next = viewports.map((v, i) => {
              const s = fitted[i];
              return s === undefined || s === v.scale ? v : { ...v, scale: s };
            });
            if (next.some((v, i) => v.scale !== state.viewports[i]?.scale)) update({ viewports: next });
          }
          refresh();
        },
        () => {
          // A failed load or job leaves the sheet's frame; the next change or showing tries again.
          busy = false;
          renderer = null;
          if (drawn === asked) drawn = null;
        },
      );
  };

  // EZD-3082 (ticket "Each time a user with edit rights opens X-1 on the Sheets screen, the Plan's current combination
  // is written to it"; AC-EZD-3082-1): with X-1 open, a member who may edit and the Plan's eyes, the layers on there
  // are saved on the open set as one change; nothing is written when the saved combination is the same.
  let planLayers: SheetsPlanLayers | null = null;
  const saveCustomLayers = () => {
    if (state.open !== CUSTOM_SHEET || !canEdit || planLayers === null || state.load !== 'ready') return;
    const set = setOf(state.kind);
    if (source?.applyEdit === undefined || set === null) return;
    const layers = planLayersShown(planLayers);
    const c = setDataChange(
      source.getState().objects,
      set,
      (data) => (sameLayers(data.customLayers, layers) ? null : { ...data, customLayers: layers }),
      newId,
    );
    if (c !== null) source.applyEdit([c]);
  };

  const screen: SheetsScreen = {
    projectId,
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load() {
      update({ load: 'loading' });
      finishAsked = null;
      void reloadChecklist();
      void reloadIssue();
      const notesBody = fetchFn(`/api/projects/${projectId}/notes`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((body: unknown) => body, () => null);
      const notes = notesBody.then(parseSetNotes);
      try {
        const res = await fetchFn(`/api/projects/${projectId}/sheet-sets`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as {
          sets: SheetSetSummary[];
          titleBlock?: ProjectTitleBlock;
          tileSignoff?: TileSignoff | null;
          canEditTitleBlock?: boolean;
        };
        loaded = body.sets;
        floorsKey = '';
        const floors = source === null ? state.floors : floorsOf();
        state = {
          ...state,
          sets: withFloors(loaded, floors),
          floors,
          titleBlock: body.titleBlock ?? null,
          tileSignoff: body.tileSignoff ?? null,
          canEditTitleBlock: body.canEditTitleBlock === true,
          notes: await notes,
        };
        abbreviations = parseAbbreviations(await notesBody);
        const keep = setOf(state.kind)?.sheets.some((s) => s.number === state.open);
        update({ load: 'ready', open: keep ? state.open : firstOf(state.kind) });
        if (shown) saveCustomLayers();
        refresh();
      } catch {
        update({ load: 'failed' });
      }
    },
    chooseSet(kind) {
      if (kind === state.kind) return;
      update({ kind, open: firstOf(kind), selected: null, pan: { x: 0, y: 0 } });
      saveCustomLayers();
      refresh();
    },
    open(number) {
      if (number === state.open) return;
      if (!setOf(state.kind)?.sheets.some((s) => s.number === number)) return;
      update({ open: number, selected: null, pan: { x: 0, y: 0 } });
      saveCustomLayers();
      refresh();
    },
    setZoom(zoom) {
      if (zoom !== state.zoom) update({ zoom });
    },
    set: () => setOf(state.kind),
    setModel(next) {
      if (next === source) return;
      unwatch?.();
      unwatch = null;
      source = next;
      drawn = null;
      if (shown && source !== null) unwatch = source.subscribe(refresh);
      refresh();
    },
    setShown(next) {
      if (next === shown) return;
      shown = next;
      unwatch?.();
      unwatch = null;
      if (shown && source !== null) unwatch = source.subscribe(refresh);
      if (shown && state.load === 'ready') void reloadChecklist();
      // EZD-718: edits made while Sheets was hidden change the draft; its clouds and Δ marks are read again.
      if (shown && state.load === 'ready') void reloadIssue();
      // EZD-1119: renders marked client-ready elsewhere, and fresh links, are read again on each return.
      if (shown) finishAsked = null;
      // EZD-3095: views saved or deleted on the 3D tab meanwhile.
      if (shown && state.savedViews.status !== 'idle') void loadSavedViews();
      // EZD-3082: coming back to X-1 from the Plan opens it again, so the Plan's combination is saved.
      if (shown) saveCustomLayers();
      refresh();
    },
    editViewport(change) {
      const set = setOf(state.kind);
      const sheet = state.open;
      if (source?.applyEdit === undefined || set === null || sheet === null || state.load !== 'ready') return false;
      const c = viewportEditChange(source.getState().objects, set, sheet, change, newId, state.floors, state.viewports);
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      return true;
    },
    addElevation(wallId) {
      const sheet = state.open;
      // EZD-3081: K-2 draws no added wall.
      if (sheet === null || sheet === CABINET_ELEVATIONS_SHEET) return false;
      const lowest = state.floors[0]?.id ?? null;
      const change = addElevationChange(state.viewports, sheet, wallId, lowest);
      return change === null ? false : screen.editViewport(change);
    },
    reloadChecklist,
    reloadTitleBlock,
    dismissDimensions() {
      const set = setOf('permit');
      const row = state.checklist?.rows.find((r) => r.id === 'dimensions');
      const ids = (row?.detail.ids as readonly string[] | undefined) ?? [];
      if (source?.applyEdit === undefined || set === null || ids.length === 0 || state.load !== 'ready') return false;
      const c = acknowledgeDimensionsChange(source.getState().objects, set, ids, newId);
      if (c === null) return false;
      source.applyEdit([c]);
      refreshChecklist(true);
      return true;
    },
    setCanEdit(next) {
      canEdit = next;
    },
    setPlanLayers(next) {
      planLayers = next;
    },
    setRcpChecks(next) {
      if (
        rcpChecks !== null &&
        rcpChecks.fanClearance === next.fanClearance &&
        rcpChecks.actMinShare === next.actMinShare
      )
        return;
      rcpChecks = { ...next };
      // Drawn again with the checks.
      drawn = null;
      same = null;
      refresh();
    },
    setSync(next) {
      unwatchSync?.();
      unwatchSync = null;
      sync = next;
      // EZD-718 (09h "Changed objects get clouds and a delta tag automatically"): each save that lands while Sheets is
      // shown reads the draft again (the server keeps the changed-object set), so a saved edit gets its cloud.
      unwatchSync =
        next?.subscribe?.((now, before) => {
          if (now.status === 'saved' && before.status !== 'saved' && shown && state.load === 'ready')
            void reloadIssue();
        }) ?? null;
    },
    issue,
    reloadIssue,
    setTool(tool) {
      if (tool !== state.tool) update({ tool, selected: null });
    },
    keyPlacement() {
      const set = setOf(state.kind);
      if (set === null) return 'every_sheet';
      return readSetData(source === null ? null : source.getState().objects, set).keyPlacement;
    },
    setKeyPlacement(placement) {
      const set = setOf(state.kind);
      if (source?.applyEdit === undefined || set === null || state.load !== 'ready') return false;
      const c = setDataChange(
        source.getState().objects,
        set,
        (data) => (data.keyPlacement === placement ? null : { ...data, keyPlacement: placement }),
        newId,
      );
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      update({});
      return true;
    },
    setSheetSize(size) {
      const set = setOf(state.kind);
      if (source?.applyEdit === undefined || set === null || state.load !== 'ready') return false;
      const c = setDataChange(
        source.getState().objects,
        set,
        (data) => (data.size === size ? null : { ...data, size }),
        newId,
      );
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      update({});
      return true;
    },
    startViewportTool() {
      update({ viewportCalls: state.viewportCalls + 1 });
    },
    startPlace3d() {
      if (!state.place3d) update({ place3d: true });
      if (state.savedViews.status !== 'loading') void loadSavedViews();
    },
    cancelPlace3d() {
      if (state.place3d) update({ place3d: false });
    },
    place3d(savedView) {
      const sheet = state.open;
      if (sheet === null || !state.savedViews.views.some((v) => v.id === savedView)) return false;
      const placed = screen.editViewport({ kind: 'add', viewport: new3dViewport(sheet, savedView) });
      if (placed && state.place3d) update({ place3d: false });
      return placed;
    },
    placeAnnotation(input) {
      const set = setOf(state.kind);
      const sheet = state.open;
      if (source?.applyEdit === undefined || set === null || sheet === null || state.load !== 'ready') return false;
      const objects = source.getState().objects;
      const all = setAnnotations(objects, set);
      const id = newId();
      let annotation: SheetAnnotation;
      if (input.kind === 'keynote') {
        const number = nextKeynoteNumber(all, sheet);
        if (number === null) return false;
        annotation = { id, sheet, kind: 'keynote', at: input.at, number, text: input.text };
      } else if (input.kind === 'callout') {
        if (!set.sheets.some((s) => s.number === input.target)) return false;
        annotation = {
          id,
          sheet,
          kind: 'callout',
          at: input.at,
          callout: input.callout,
          label: nextCalloutLabel(all, input.target),
          target: input.target,
        };
      } else if (input.kind === 'text') {
        annotation = { id, sheet, kind: 'text', at: input.at, text: input.text };
      } else {
        // EZD-718 (Q-0200): a manual cloud carries the revision it is drawn in, once the revisions are known.
        annotation =
          state.issue.load === 'ready'
            ? { id, sheet, kind: 'cloud', boundary: input.boundary, rev: state.issue.nextRev }
            : { id, sheet, kind: 'cloud', boundary: input.boundary };
      }
      const c = annotationEditChange(objects, set, { kind: 'add', annotation }, newId);
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      return true;
    },
    removeAnnotation(id) {
      const set = setOf(state.kind);
      if (source?.applyEdit === undefined || set === null || state.load !== 'ready') return false;
      const c = annotationEditChange(source.getState().objects, set, { kind: 'remove', id }, newId);
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      return true;
    },
    removeCloud(id) {
      const permit = setOf('permit');
      const rev = state.revision.rev;
      const cloud = state.revision.clouds.find((c) => c.id === id);
      if (cloud === undefined || permit === null) return false;
      if (cloud.source === 'manual') return screen.removeAnnotation(id);
      if (source?.applyEdit === undefined || rev === null || state.load !== 'ready') return false;
      const c = setDataChange(
        source.getState().objects,
        permit,
        (d) => hideCloud(d, rev, id),
        newId,
      );
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      return true;
    },
    setRevisionNote(text) {
      const permit = setOf('permit');
      const rev = state.revision.rev;
      if (
        source?.applyEdit === undefined ||
        permit === null ||
        rev === null ||
        state.load !== 'ready'
      )
        return false;
      const c = setDataChange(
        source.getState().objects,
        permit,
        (d) => withRevisionNote(d, rev, text),
        newId,
      );
      if (c === null) return false;
      source.applyEdit([c]);
      refresh();
      return true;
    },
    selectAnnotation(id) {
      if (id !== state.selected) update({ selected: id });
    },
    detailFor(annotationId) {
      const a = state.annotations.find((x) => x.id === annotationId);
      if (a === undefined || a.kind !== 'callout' || source === null) return null;
      return detailNamedBy(source.getState().objects, a);
    },
    detailOfCallout(objectId) {
      return source === null ? null : detailOfCallout(source.getState().objects, objectId);
    },
    setPan(pan) {
      if (pan.x !== state.pan.x || pan.y !== state.pan.y) update({ pan });
    },
    openReview(run) {
      // A new `n` each time, so Check pressed again with the list open runs it again.
      update({ review: { run, n: (state.review?.n ?? 0) + 1 } });
    },
    closeReview() {
      if (state.review !== null) update({ review: null });
    },
    dispose() {
      disposed = true;
      unwatchDefaults();
      unwatch?.();
      unwatch = null;
      unwatchSync?.();
      unwatchSync = null;
      shown = false;
      const r = renderer;
      renderer = null;
      void r?.then((x) => x.dispose(), () => {});
      hiddenLine?.dispose();
      hiddenLine = null;
    },
  };
  return screen;
}
