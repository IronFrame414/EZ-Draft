// EZD-1119 (S13 Decisions 1, 10 "R1.0 Finish schedule + renders"; 09h decimal numbering; vault/build/assumptions/
// EZD-1119.md Settled "Finish schedule rows (room, item, finish)"): the finish schedule R1.0 prints. Taken from the
// model it is given (the working copy), objects not in Demo:
//   cabinets (every cabinet member and trim) catalogItemId; countertops materialItemId; fixtures and openings
//   catalogItemId (EZD-1602); beam sets finishItemId (EZD-516, assumptions EZD-1001c); wall faces finishItemId (the
//   room on that face's side); room floor and ceiling finish ids (EZD-1007).
// One row per distinct item per room. Room = the room's name ("No room" outside rooms); Item = the catalog name with
// brand and model; Finish = catalog_item.finish. Sorted by room, then catalog group order. No prices, no quantities.
// Deleted catalog items still print (the caller reads them by id). Pure: the sheet worker, the Sheets screen and the
// PDF export all build the same rows (R7).
import {
  cabinetFootprints,
  parseStoredObject,
  pointInRing,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { modelIndex, type RoomObject } from '../code-check/model-index';

// Printed English, as every sheet (S13 Decision 7); wording rows in vault/build/assumptions/EZD-1119.md.
export const NO_ROOM = 'No room';
export const NO_FINISH = '—';

/** One placed finish: the room it is in (null outside every room) and the catalog item. */
export type FinishRef = { roomId: string | null; room: string | null; itemId: string };

/** The catalog fields the schedule prints (never a price). */
export type FinishCatalogItem = {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  finish: string | null;
  category: string;
};

export type FinishScheduleRow = { room: string; item: string; finish: string };

const lower = (s: string) => s.toLowerCase();
const isDemo = (o: ModelObject) => (o.data as { status?: unknown }).status === 'demo';

const CABINET_MEMBERS: ReadonlySet<string> = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

type Attrs = Record<string, unknown>;
const attrsOf = (o: ModelObject): Attrs => ((o.data as { attributes?: Attrs }).attributes ?? {}) as Attrs;
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

const centre = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// The model's stored objects, parsed (the ones that do not parse are left out).
export function parsedObjects(objects: Iterable<StoredObject>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const o of objects) {
    const r = parseStoredObject(o);
    if (r.ok) out.push(r.object);
  }
  return out;
}

/** The placed finishes of a model, one per distinct item per room, in model order. */
export function finishScheduleRefs(objects: readonly ModelObject[]): FinishRef[] {
  const live = objects.filter((o) => !isDemo(o));
  const index = modelIndex({ objects: [...live] });
  const rooms = index.rooms;
  const out: FinishRef[] = [];
  const seen = new Set<string>();
  const add = (room: RoomObject | null, itemId: string | null) => {
    if (itemId === null) return;
    const key = `${room === null ? '' : lower(room.id)}|${lower(itemId)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ roomId: room?.id ?? null, room: room?.data.attributes.name ?? null, itemId });
  };
  // The room on `level` holding `p`; the first by name when rooms overlap.
  const roomAt = (p: Point, level: string): RoomObject | null =>
    rooms
      .filter((r) => lower(r.data.level) === lower(level) && pointInRing(p, r.data.geometry.boundary))
      .sort((a, b) => byText(a.data.attributes.name, b.data.attributes.name))[0] ?? null;
  const firstOf = (list: readonly RoomObject[]): RoomObject | null =>
    [...list].sort((a, b) => byText(a.data.attributes.name, b.data.attributes.name))[0] ?? null;

  // Cabinets: each base member by the middle of its footprint; a run's other members (uppers, trim) by its first
  // placed base member, else by the rooms the run sits in.
  const memberRoom = new Map<string, RoomObject | null>();
  const runRoom = new Map<string, RoomObject | null>();
  const levels = new Set(
    live.filter((o) => o.type === 'cabinet_run').map((o) => (o.data as { level: string }).level),
  );
  for (const level of levels)
    for (const f of cabinetFootprints(live, level)) {
      const room = roomAt(centre(f.outline), level);
      memberRoom.set(lower(f.id), room);
      if (!runRoom.has(lower(f.runId)) || runRoom.get(lower(f.runId)) === null) runRoom.set(lower(f.runId), room);
    }
  const runOfMember = new Map<string, string>();
  for (const o of live) {
    if (o.type !== 'cabinet_run') continue;
    for (const id of [...o.data.attributes.base, ...o.data.attributes.upper]) runOfMember.set(lower(id), o.id);
    if (!runRoom.has(lower(o.id)) || runRoom.get(lower(o.id)) === null)
      runRoom.set(lower(o.id), firstOf(index.roomsOf(o)));
  }

  for (const o of live) {
    const a = attrsOf(o);
    if (CABINET_MEMBERS.has(o.type)) {
      // A placed base member keeps its own answer, even outside every room.
      const run = runOfMember.get(lower(o.id));
      const room = memberRoom.has(lower(o.id))
        ? (memberRoom.get(lower(o.id)) ?? null)
        : run === undefined
          ? null
          : (runRoom.get(lower(run)) ?? null);
      add(room, idOf(a.catalogItemId));
    } else if (o.type === 'cabinet_trim') {
      add(runRoom.get(lower(o.data.geometry.runId)) ?? null, idOf(a.catalogItemId));
    } else if (o.type === 'countertop_piece') {
      const outline = o.data.geometry.outline;
      add(outline.length === 0 ? null : roomAt(centre(outline), o.data.level), idOf(a.materialItemId));
    } else if (o.type === 'opening') {
      // An opening lists in each room it opens into (a door between two rooms in both).
      const into = index.roomsOfOpening(o);
      if (into.length === 0) add(null, idOf(a.catalogItemId));
      for (const r of into) add(r, idOf(a.catalogItemId));
    } else if (o.type === 'fixture') {
      add(firstOf(index.roomsOf(o)), idOf(a.catalogItemId));
    } else if (o.type === 'beam') {
      add(rooms.find((r) => lower(r.id) === lower(o.data.geometry.roomId)) ?? null, idOf(o.data.attributes.finishItemId));
    } else if (o.type === 'wall') {
      const faces = o.data.attributes.finishItemId;
      if (faces === undefined) continue;
      const borders = index.bordersOf(o);
      for (const side of ['left', 'right'] as const) {
        const item = idOf(faces[side]);
        if (item === null) continue;
        const on = borders.filter((b) => b.side === side).map((b) => b.room);
        if (on.length === 0) add(null, item);
        for (const r of on) add(r, item);
      }
    } else if (o.type === 'room') {
      add(o, idOf(o.data.attributes.floorFinishItemId));
      add(o, idOf(o.data.attributes.ceilingFinishItemId));
    }
  }
  return out;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The item cell: the catalog name, then brand and model when given ("Shaker Base - Acme SB24"). */
export function finishItemText(item: Pick<FinishCatalogItem, 'name' | 'brand' | 'model'>): string {
  const maker = [item.brand, item.model].filter((s): s is string => s !== null && s.trim() !== '').join(' ');
  return maker === '' ? item.name : `${item.name} - ${maker}`;
}

// The catalog group order (lib/catalog/catalog.ts CATALOG_CATEGORIES; finish-schedule.test.ts keeps the two the same).
// Listed here because importing catalog.ts brings its label message keys into every page that reaches this file, and
// splitting catalog.ts put the editor route 5 bytes over its 500,000 byte budget.
export const FINISH_GROUP_ORDER = [
  'cabinets',
  'countertops',
  'tile',
  'plumbing_fixtures',
  'lighting',
  'appliances',
  'hardware',
  'paint',
  'windows_doors',
  'trim_beams',
  'electrical',
] as const;
const CATALOG_CATEGORIES: readonly string[] = FINISH_GROUP_ORDER;

const groupOrder = (category: string): number => {
  const i = CATALOG_CATEGORIES.indexOf(category);
  return i < 0 ? CATALOG_CATEGORIES.length : i;
};

/**
 * The schedule's rows: one per ref whose item is known, sorted by room name ("No room" last), then catalog group
 * order, then item. A ref whose item cannot be read is left out.
 */
export function finishScheduleRows(
  refs: readonly FinishRef[],
  items: readonly FinishCatalogItem[],
): FinishScheduleRow[] {
  const byId = new Map(items.map((i) => [lower(i.id), i]));
  const rows: { room: string | null; group: number; row: FinishScheduleRow }[] = [];
  for (const r of refs) {
    const item = byId.get(lower(r.itemId));
    if (item === undefined) continue;
    rows.push({
      room: r.room,
      group: groupOrder(item.category),
      row: {
        room: r.room ?? NO_ROOM,
        item: finishItemText(item),
        finish: item.finish === null || item.finish.trim() === '' ? NO_FINISH : item.finish,
      },
    });
  }
  rows.sort(
    (a, b) =>
      (a.room === null ? 1 : 0) - (b.room === null ? 1 : 0) ||
      byText(a.row.room, b.row.room) ||
      a.group - b.group ||
      byText(a.row.item, b.row.item),
  );
  return rows.map((r) => r.row);
}

/** The catalog item ids a model's finish schedule reads, distinct, sorted. */
export function finishItemIds(refs: readonly FinishRef[]): string[] {
  return [...new Set(refs.map((r) => lower(r.itemId)))].sort();
}
