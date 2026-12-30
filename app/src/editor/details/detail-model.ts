// EZD-801 (S10 Data shown; S10 Controls; vault/build/assumptions/EZD-801.md Settled "Detail number", "Status bar",
// "detail.created / detail.updated"): the detail editor's pure model helpers. A detail is a `detail` model object in
// the editor's model store; every change is one store edit, so it saves through the model outbox, offline too, and
// undoes as one step. Pure; no React.
import {
  CURRENT_SCHEMA_VERSION,
  detailDataSchema,
  newDetailData,
  parseStoredObject,
  SHEET_SIZES,
  type DetailData,
  type DetailScale,
  type DetailStart,
  type LineRole,
  type SheetSize,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { defaultSheetSetData, sheetsForSet, withFloorSheets } from '../../lib/sheets/sheet-set';
import {
  DETAILS_SHEET,
  isDetailsContinuation,
  placedDetailSheets,
  withDetailSheets,
} from '../../lib/sheets/detail-series';
import { factObjectsOf, tradeFacts, withTradeSheets } from '../../lib/sheets/trade-sheets';
import { SCHEDULE_SHEET, scheduleRowsOf, withScheduleSheets } from '../../lib/sheets/cabinet-schedule-table';
import { listFloors } from '../floors/floors';
import type { Change, Objects } from '../model/patches';
import type { MessageKey } from '../../server/messages/catalog';

export type DetailEntry = { id: string; data: DetailData };

/** The detail stored under `id`, parsed; null when there is none or it does not parse. */
export function detailOf(objects: Objects, id: string | null): DetailData | null {
  if (id === null) return null;
  const v = objects.get(id);
  if (v === undefined || v.type !== 'detail') return null;
  const parsed = parseStoredObject({
    id,
    type: v.type,
    schema_version: v.schemaVersion,
    data: v.data,
  });
  return parsed.ok && parsed.object.type === 'detail' ? parsed.object.data : null;
}

/** The project's live details in the store, newest (highest number) first. */
export function detailsOf(objects: Objects): DetailEntry[] {
  const out: DetailEntry[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'detail') continue;
    const data = detailOf(objects, id);
    if (data !== null) out.push({ id, data });
  }
  return out.sort((a, b) => b.data.number - a.data.number);
}

/**
 * The number a new detail takes: past every number the server has seen (deleted details included) and every number
 * in the store (details made on this device and not yet saved).
 */
export function nextDetailNumber(serverNext: number, objects: Objects): number {
  let next = Math.max(1, serverNext);
  for (const d of detailsOf(objects)) next = Math.max(next, d.data.number + 1);
  return next;
}

const valueOf = (data: DetailData): ObjectValue => ({
  type: 'detail',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as unknown as Record<string, unknown>,
});

/** The store change that writes `data` as detail `id`. */
export const detailChange = (id: string, data: DetailData): Change => ({
  id,
  value: valueOf(data),
});

/**
 * The store change that writes `data` as detail `id`, or null when the detail schema refuses it (a title over
 * DETAIL_TITLE_MAX, a control character, a list past its cap). A refused edit is never applied: the detail would stop
 * parsing, leave the editor and the Library list, and the server would refuse the save.
 */
export function detailEdit(id: string, data: DetailData): Change | null {
  return detailDataSchema.safeParse(data).success ? detailChange(id, data) : null;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]+/g;

/** One-line text as typed or pasted: each run of control characters (a tab, a line break) becomes one space. */
export const oneLine = (s: string): string => s.replace(CONTROL, ' ');

export function createDetail(o: {
  id: string;
  number: number;
  title: string;
  scale: DetailScale;
  start: DetailStart;
  layerId: string;
  layerName: string;
  /** EZD-812: the Underlay start's stored image and calibration. */
  underlay?: DetailData['underlay'];
  /** EZD-811: the Cut from model start's cut regions, on the new layer. */
  shapes?: DetailData['shapes'];
  /**
   * EZD-912 (Q-0786): a callout placed on the architect's reference: the locked "Architect reference" layer, after the
   * first, and its lines, before the cut (drawn under it).
   */
  reference?: {
    layer: DetailData['layers'][number];
    shapes: DetailData['shapes'];
    texts?: DetailData['texts'];
  };
}): Change | null {
  const data = newDetailData({ ...o, title: oneLine(o.title).trim() });
  const ref = o.reference;
  return detailEdit(o.id, {
    ...data,
    layers: ref === undefined ? data.layers : [...data.layers, ref.layer],
    underlay: o.underlay ?? null,
    shapes: [...(ref?.shapes ?? []), ...(o.shapes ?? [])],
    texts: ref?.texts ?? [],
  });
}

/** The inspector's Keynotes "+ Add": a row numbered after the highest (S10 "Numbers sequential"). */
export function withNewKeynote(d: DetailData, id: string): DetailData {
  const n = d.keynotes.reduce((m, k) => Math.max(m, k.number), 0) + 1;
  return { ...d, keynotes: [...d.keynotes, { id, number: n, text: '', bubble: null }] };
}

export function withKeynoteText(d: DetailData, id: string, text: string): DetailData {
  const clean = oneLine(text);
  return { ...d, keynotes: d.keynotes.map((k) => (k.id === id ? { ...k, text: clean } : k)) };
}

export function withNewStep(d: DetailData, id: string): DetailData {
  return { ...d, steps: [...d.steps, { id, text: '', layer: null }] };
}

export function withStepText(d: DetailData, id: string, text: string): DetailData {
  const clean = oneLine(text);
  return { ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, text: clean } : s)) };
}

/**
 * EZD-817 (AC-EZD-817-1; S10 Add part "Inserts a reusable part"; EZD-806 Settled "Part fields": parts are copies of
 * the library): a company library part added as a parts-list row: its name and size copied, qty 1, new (not existing),
 * the library part's id kept, no shapes linked yet.
 */
export function withLibraryPart(
  d: DetailData,
  id: string,
  part: { id: string; name: string; size: string },
  selection: readonly string[] = [],
): DetailData {
  // EZD-806 Settled "Part fields": the selected shapes become the part's shapes (only shapes: a selected text, leader,
  // dimension or keynote bubble is not linked; each shape once).
  const shapes = new Set(d.shapes.map((s) => s.id));
  const shapeIds = [...new Set(selection)].filter((s) => shapes.has(s));
  return {
    ...d,
    parts: [
      ...d.parts,
      {
        id,
        name: oneLine(part.name).trim(),
        size: oneLine(part.size).trim(),
        qty: 1,
        existing: false,
        libraryPartId: part.id,
        shapeIds,
      },
    ],
  };
}

/** EZD-806 (S10 Part row; Settled "Part fields"): the most a part's qty may be (the detail schema's limit). */
export const PART_QTY_MAX = 100000;

/**
 * EZD-806 (Settled "Part fields": qty is a whole number ≥ 1): a part's qty typed in its row. Anything else (blank, 0, a
 * fraction, a negative, over PART_QTY_MAX) is refused (null) and the row goes back to its qty.
 */
export function withPartQty(d: DetailData, id: string, typed: string): DetailData | null {
  const clean = typed.trim();
  if (!/^\d+$/.test(clean)) return null;
  const qty = Number(clean);
  if (qty < 1 || qty > PART_QTY_MAX) return null;
  const part = d.parts.find((p) => p.id === id);
  if (part === undefined || part.qty === qty) return null;
  return { ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, qty } : p)) };
}

/** EZD-806 (S10 Part row "'ex.' qty means existing"): a part marked existing or new; its qty is kept for when it is new. */
export function withPartExisting(d: DetailData, id: string, existing: boolean): DetailData | null {
  const part = d.parts.find((p) => p.id === id);
  if (part === undefined || part.existing === existing) return null;
  return { ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, existing } : p)) };
}

/**
 * EZD-806 (Settled "Part fields": a row click selects the part's shapes): the part's shapes still drawn, on a shown and
 * unlocked layer (the ones a click on the canvas could pick).
 */
export function partShapes(d: DetailData, id: string): string[] {
  const part = d.parts.find((p) => p.id === id);
  if (part === undefined) return [];
  const open = new Set(d.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
  const shapes = new Set(d.shapes.filter((s) => open.has(s.layer)).map((s) => s.id));
  return part.shapeIds.filter((s) => shapes.has(s));
}

export function withNewLayer(d: DetailData, id: string, name: string): DetailData {
  return { ...d, layers: [...d.layers, { id, name, visible: true, locked: false }] };
}

/**
 * EZD-808 (Settled "Layers": rename): the layer renamed to `name` as one line, trimmed; null when nothing is left, so
 * the field goes back to the stored name (the schema needs a name with ink).
 */
export function withLayerName(d: DetailData, id: string, name: string): DetailData | null {
  const clean = oneLine(name).trim();
  if (clean === '') return null;
  return { ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, name: clean } : l)) };
}

/**
 * EZD-808 (Settled "Layers": "New shapes go on the active layer"): the layer new shapes go on. The one picked in the
 * Layers tab while it is shown and unlocked; otherwise (none picked, hidden, locked or gone) the first shown, unlocked
 * layer; null when there is none (nothing can be drawn).
 */
export function activeLayerFor(d: DetailData, picked: string | null): string | null {
  const open = d.layers.filter((l) => l.visible && !l.locked);
  return (open.find((l) => l.id === picked) ?? open[0])?.id ?? null;
}

export function withLayerVisible(d: DetailData, id: string, visible: boolean): DetailData {
  return { ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, visible } : l)) };
}

/** S10 Data shown "source badge": Custom (Blank, Parts, Underlay), From model (Cut) or Library copy. */
export function badgeKey(d: DetailData): MessageKey {
  if (d.librarySourceId !== null || d.start === 'copy') return 'office.detail.badge.library';
  if (d.start === 'cut') return 'office.detail.badge.model';
  return 'office.detail.badge.custom';
}

/** S10 Line role row: the pen width of each role, in mm (0.50, 0.18, 0.25, 0.18). */
export const PEN_WIDTH_MM: Readonly<Record<LineRole, string>> = {
  cut: '0.50',
  beyond: '0.18',
  hidden: '0.25',
  center: '0.18',
};

/**
 * S10 Inspector Scale toggle: the company's offered scales (Defaults "Detail scales offered", all seven by default; the
 * board's 1 1/2", 3", NTS are sample: EZD-807 Settled "Scale toggle options"), plus the detail's own scale when the
 * company no longer offers it, so the toggle always shows what the detail is.
 */
export function scaleChoices(
  current: DetailScale | null,
  offered: readonly DetailScale[],
): DetailScale[] {
  return current === null || offered.includes(current) ? [...offered] : [...offered, current];
}

/**
 * EZD-807 (S10 NTS indicator card; Settled "Scale toggle options": "The NTS card's switch sets NTS or returns to the
 * last true scale"): the scale the card's switch gives. On a true scale it gives NTS; on NTS it gives the last true
 * scale the detail had, or, when it has had none this visit, the New detail default among the offered true scales.
 */
export function ntsSwitched(
  current: DetailScale,
  lastTrue: DetailScale | null,
  offered: readonly DetailScale[],
): DetailScale {
  if (current !== 'nts') return 'nts';
  if (lastTrue !== null && lastTrue !== 'nts') return lastTrue;
  const trueScales = offered.filter((s) => s !== 'nts');
  return trueScales.length === 0 ? '1-1/2' : newDetailScale(trueScales);
}

// Message keys take no '/' or '-': 3/4 reads scale.3_4, 1-1/2 reads scale.1_1_2.
export const scaleKey = (s: DetailScale): MessageKey =>
  `office.detail.scale.${s.replace(/[/-]/g, '_')}` as MessageKey;

/** S10 Inspector Sheet select (A5.0, A4.0); default A5.0. */
export const DETAIL_SHEETS: readonly string[] = [DETAILS_SHEET, SCHEDULE_SHEET];

/**
 * EZD-810 (Settled "Placement; Sheet select": "Sheet select lists every permit set sheet, A5.0 first and default"):
 * the permit set's sheets for the model (its floors' plan copies, its trade sheets, the cabinet schedule's continuation
 * sheets and the detail continuation sheets the placed details name), A5.0 and its continuations first, then the rest in set order. The project's scope boxes are not read here, so
 * the reflected ceiling plan sheet is not offered (vault/build/assumptions/EZD-810.md).
 */
export function detailSheetChoices(objects: Objects): string[] {
  const floors = listFloors(objects).map(({ id, name }) => ({ id, name }));
  const stored = [...objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }));
  // The Sheets screen's chain for the permit set (sheets-screen-store.ts withFloors); its countertop sheets are the
  // client set's only.
  const floored = withFloorSheets(sheetsForSet('permit', []), floors);
  const traded = withTradeSheets(floored, 'permit', tradeFacts(factObjectsOf(objects)), floors);
  const scheduled = withScheduleSheets(traded, permitSetSize(objects), scheduleRowsOf(stored).length);
  const set = withDetailSheets(scheduled, 'permit', placedDetailSheets(stored));
  const numbers = set.map((s) => s.number);
  const details = numbers.filter((n) => n === DETAILS_SHEET || isDetailsContinuation(n));
  return [...details, ...numbers.filter((n) => !details.includes(n))];
}

/** EZD-810: the detail placed at `at`: its placement and its Sheet, in one edit (Settled "Place is one undo step"). */
export function withPlacement(d: DetailData, at: { sheet: string; position: { x: number; y: number } }): DetailData {
  return { ...d, sheet: at.sheet, placement: { sheet: at.sheet, position: { x: at.position.x, y: at.position.y } } };
}

/** EZD-810: the permit set's paper: its stored sheet_set's size, else the default (11x17 since EZD-3088a). */
export function permitSetSize(objects: Objects): SheetSize {
  for (const v of objects.values()) {
    if (v.type !== 'sheet_set') continue;
    const d = v.data as { kind?: unknown; size?: unknown };
    if (d.kind === 'permit' && SHEET_SIZES.some((s) => s === d.size)) return d.size as SheetSize;
  }
  return defaultSheetSetData('permit').size;
}

// EZD-802 (S10 Decision 10; vault/build/assumptions/EZD-802.md Settled "Start tiles", "Scale default"): the New detail
// dialog's choices. Cut from model (EZD-811), Underlay (EZD-812) and Copy saved detail (EZD-814) stay hidden until
// their tickets ship; a later ticket adds its start here. EZD-812 adds Underlay (Decision 10 order). EZD-814 adds Copy
// saved detail, last in Decision 10 order.
export const NEW_DETAIL_STARTS: readonly DetailStart[] = ['blank', 'parts', 'underlay', 'copy'];

// The Defaults row "Detail scales offered" (detail_scales) keeps its scales as the registry writes them
// (lib/defaults/registry.ts DETAIL_SCALES: '1 1/2'); a detail keeps them as the detail schema writes them ('1-1/2').
const SCALE_OF_SETTING: Readonly<Record<string, DetailScale>> = {
  '3/4': '3/4',
  '1': '1',
  '1 1/2': '1-1/2',
  '3': '3',
  '6': '6',
  full: 'full',
  nts: 'nts',
};
const SCALE_ORDER: readonly DetailScale[] = ['3/4', '1', '1-1/2', '3', '6', 'full', 'nts'];

/**
 * The scales the company offers (S10 Scale "Options list is a setting under Defaults"; S10 Decision 2), smallest
 * first with NTS last. A Default not read yet, or one that offers none, gives every scale (the row's default).
 */
export function offeredScales(values: Readonly<Record<string, unknown>>): DetailScale[] {
  const v = values['detail_scales'];
  const picked = new Set<DetailScale>();
  if (Array.isArray(v))
    for (const s of v) {
      const scale = typeof s === 'string' ? SCALE_OF_SETTING[s] : undefined;
      if (scale !== undefined) picked.add(scale);
    }
  return picked.size === 0 ? [...SCALE_ORDER] : SCALE_ORDER.filter((s) => picked.has(s));
}

/** The New detail Scale picked at first: 1 1/2" = 1'-0" when offered, else the first offered scale. */
export function newDetailScale(offered: readonly DetailScale[]): DetailScale {
  return offered.includes('1-1/2') ? '1-1/2' : (offered[0] ?? '1-1/2');
}

/**
 * EZD-805 (Settled "Dimension kinds": "Fractions to detail_dimension_rounding (default 1/16\")"; Q-0207): the Defaults
 * row's rounding in inches; 1/16" while it is not set or not a positive number.
 */
export function detailRounding(values: Readonly<Record<string, unknown>>): number {
  const v = values['detail_dimension_rounding'];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1 / 16;
}
