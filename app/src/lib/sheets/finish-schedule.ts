// EZD-1119 (S13 Decisions 1, 10 "R1.0 Finish schedule + renders"; 09h decimal numbering): the finish schedule R-1
// prints, taken from the model it is given (the working copy), objects not in Demo.
// EZD-3136 (2.5D build spec "Selections and materials > Rules": "Sheets never print who supplies a material, only the
// material and spec"; "Generated views > Flattened plan sheets": "No text states who supplies a material. Sheets list
// only the material or spec."; AC-EZD-3136-1..3; vault/build/assumptions/EZD-3136.md): the rows read the material
// slots (EZD-3121 to EZD-3123) and the project's selections (EZD-3124), not the catalog. One row per filled slot per
// room (the same surface and selection in one room once); an empty slot, or one naming a selection that cannot be
// read, prints no row. Room = the room's name ("No room" outside rooms); Surface = what the slot is; Material and spec
// = the selection's values for its kind, never its link, image, a supplier, a lead time or a price. Sorted by room,
// then surface order, then surface, then material. Pure: the sheet worker, the Sheets screen and the PDF export all
// build the same rows (R7).
import {
  CABINET_BOX_SLOT_KEYS,
  COUNTER_SLOT_KEYS,
  FIXTURE_SLOT_KEYS,
  LIGHT_SLOT_KEYS,
  ROOM_SLOT_KEYS,
  SOFFIT_SLOT_KEYS,
  TRAY_SLOT_KEYS,
  cabinetFootprints,
  isLightDeviceKind,
  parseStoredObject,
  pointInRing,
  slotSelection,
  type MaterialSlotValue,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { modelIndex, type RoomObject } from '../code-check/model-index';
import type { ColorSheen, TileLayoutPattern } from '../selections/kinds';

// Printed English, as every sheet (S13 Decision 7); wording rows in vault/build/assumptions/EZD-1119.md and EZD-3136.md.
export const NO_ROOM = 'No room';

/** One filled slot: the room it is in (null outside every room), what it is, and the selection it names. */
export type FinishRef = {
  roomId: string | null;
  room: string | null;
  surface: string;
  /** The surface's place in the printed order (SURFACE_ORDER). */
  rank: number;
  selectionId: string;
};

/**
 * The selection values the schedule may print, by kind. Nothing else is carried: no link, no image path, no supplier,
 * no lead time, no price (the selection table has none of the last three).
 */
export type FinishSelection =
  | { id: string; kind: 'color'; name: string; data: { brand: string | null; code: string | null; sheen: ColorSheen | null } }
  | { id: string; kind: 'product_image'; name: string; data: { productName: string | null; width: number; height: number } }
  | {
      id: string;
      kind: 'tile_plank';
      name: string;
      data: { width: number; length: number; pattern: TileLayoutPattern; groutWidth: number; groutColor: string };
    }
  | { id: string; kind: 'stone_slab'; name: string; data: { width: number; height: number } };

export type FinishScheduleRow = { room: string; surface: string; material: string };

const lower = (s: string) => s.toLowerCase();
const isDemo = (o: ModelObject) => (o.data as { status?: unknown }).status === 'demo';

type Attrs = Record<string, unknown>;
type Materials = Readonly<Record<string, MaterialSlotValue | undefined>> | undefined;
const attrsOf = (o: ModelObject): Attrs => ((o.data as { attributes?: Attrs }).attributes ?? {}) as Attrs;
const materialsOf = (o: ModelObject): Materials => attrsOf(o).materials as Materials;
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

const centre = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// The surface each slot prints as. A slot's own name in the inspector (EZD-3125) is read with its object selected;
// on the schedule the object is not shown, so the cabinet slots name the cabinet.
const SLOT_SURFACE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  room: {
    floor: 'Floor',
    ceiling: 'Ceiling',
    trim_base: 'Base trim',
    trim_casing: 'Casing',
    trim_crown: 'Crown',
  },
  soffit: { soffit_face: 'Soffit face' },
  ceiling_shape: { tray_face: 'Tray face' },
  cabinet_box: {
    box: 'Cabinet box',
    fronts: 'Cabinet fronts',
    end_panels: 'Cabinet end panels',
    hardware: 'Cabinet hardware',
  },
  cabinet_run: { counter: 'Counter' },
  countertop_piece: { counter: 'Counter' },
  fixture: { body: 'Fixture' },
  device: { body: 'Light' },
};
export const WALL_BAND = 'Wall band {n}';
export const WALL_BACKSPLASH = 'Backsplash';
export const WALL_AREA = 'Wall tile area {n}';

// The printed order of surfaces within a room: floor up to ceiling, then the walls, then what stands in the room.
const SURFACE_ORDER = [
  'Floor',
  'Ceiling',
  'Soffit face',
  'Tray face',
  'Base trim',
  'Casing',
  'Crown',
  WALL_BAND,
  WALL_BACKSPLASH,
  WALL_AREA,
  'Cabinet box',
  'Cabinet fronts',
  'Cabinet end panels',
  'Cabinet hardware',
  'Counter',
  'Fixture',
  'Light',
] as const;
const rankOf = (surface: string): number => {
  const i = (SURFACE_ORDER as readonly string[]).indexOf(surface);
  return i < 0 ? SURFACE_ORDER.length : i;
};

// The model's stored objects, parsed (the ones that do not parse are left out).
export function parsedObjects(objects: Iterable<StoredObject>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const o of objects) {
    const r = parseStoredObject(o);
    if (r.ok) out.push(r.object);
  }
  return out;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type Zone = { id: string; selectionId: string | null; kind?: string };
const zonesOf = (attrs: Attrs, field: 'faces' | 'faceAreas', side: 'left' | 'right'): Zone[] => {
  const f = attrs[field] as Partial<Record<'left' | 'right', Zone[]>> | undefined;
  return f?.[side] ?? [];
};

/** The filled slots of a model, one per surface and selection per room, in model order. */
export function finishScheduleRefs(objects: readonly ModelObject[]): FinishRef[] {
  const live = objects.filter((o) => !isDemo(o));
  const index = modelIndex({ objects: [...live] });
  const rooms = index.rooms;
  const out: FinishRef[] = [];
  const seen = new Set<string>();
  const add = (room: RoomObject | null, surface: string, selectionId: string | null) => {
    if (selectionId === null) return;
    const key = `${room === null ? '' : lower(room.id)}|${surface}|${lower(selectionId)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      roomId: room?.id ?? null,
      room: room?.data.attributes.name ?? null,
      surface,
      rank: rankOf(surface.replace(/\d+$/, '{n}')),
      selectionId,
    });
  };
  // Every filled slot of `keys` on `o`, in the room `room`.
  const addSlots = (o: ModelObject, keys: readonly string[], room: RoomObject | null) => {
    const materials = materialsOf(o);
    if (materials === undefined) return;
    const names = SLOT_SURFACE[o.type] ?? {};
    for (const k of keys) add(room, names[k] ?? k, idOf(slotSelection(materials, k)));
  };
  // The room on `level` holding `p`; the first by name when rooms overlap.
  const roomAt = (p: Point, level: string): RoomObject | null =>
    rooms
      .filter((r) => lower(r.data.level) === lower(level) && pointInRing(p, r.data.geometry.boundary))
      .sort((a, b) => byText(a.data.attributes.name, b.data.attributes.name))[0] ?? null;
  const firstOf = (list: readonly RoomObject[]): RoomObject | null =>
    [...list].sort((a, b) => byText(a.data.attributes.name, b.data.attributes.name))[0] ?? null;

  // Cabinets: each base member by the middle of its footprint; a run by its first placed base member, else by the
  // rooms the run sits in.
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
    if (o.type === 'room') {
      addSlots(o, ROOM_SLOT_KEYS, o);
    } else if (o.type === 'cabinet_box') {
      // A placed member keeps its own answer, even outside every room; an upper takes its run's.
      const run = runOfMember.get(lower(o.id));
      const room = memberRoom.has(lower(o.id))
        ? (memberRoom.get(lower(o.id)) ?? null)
        : run === undefined
          ? null
          : (runRoom.get(lower(run)) ?? null);
      addSlots(o, CABINET_BOX_SLOT_KEYS, room);
    } else if (o.type === 'cabinet_run') {
      addSlots(o, COUNTER_SLOT_KEYS, runRoom.get(lower(o.id)) ?? null);
    } else if (o.type === 'countertop_piece') {
      const outline = o.data.geometry.outline;
      addSlots(o, COUNTER_SLOT_KEYS, outline.length === 0 ? null : roomAt(centre(outline), o.data.level));
    } else if (o.type === 'fixture') {
      addSlots(o, FIXTURE_SLOT_KEYS, firstOf(index.roomsOf(o)));
    } else if (o.type === 'device') {
      if (isLightDeviceKind(String(attrsOf(o).kind))) addSlots(o, LIGHT_SLOT_KEYS, firstOf(index.roomsOf(o)));
    } else if (o.type === 'soffit') {
      const boundary = o.data.geometry.boundary;
      addSlots(o, SOFFIT_SLOT_KEYS, boundary.length === 0 ? null : roomAt(centre(boundary), o.data.level));
    } else if (o.type === 'ceiling_shape') {
      if (o.data.attributes.kind === 'tray')
        addSlots(o, TRAY_SLOT_KEYS, rooms.find((r) => lower(r.id) === lower(o.data.geometry.roomId)) ?? null);
    } else if (o.type === 'wall') {
      // Each zone lists in the room on its face's side, or "No room" when that side borders none.
      const a = attrsOf(o);
      const borders = index.bordersOf(o);
      for (const side of ['left', 'right'] as const) {
        const on = borders.filter((b) => b.side === side).map((b) => b.room);
        const zone = (surface: string, selectionId: string | null) => {
          if (on.length === 0) add(null, surface, selectionId);
          for (const r of on) add(r, surface, selectionId);
        };
        zonesOf(a, 'faces', side).forEach((b, i) => zone(WALL_BAND.replace('{n}', String(i + 1)), idOf(b.selectionId)));
        let n = 0;
        for (const z of zonesOf(a, 'faceAreas', side))
          zone(z.kind === 'backsplash' ? WALL_BACKSPLASH : WALL_AREA.replace('{n}', String(++n)), idOf(z.selectionId));
      }
    }
  }
  return out;
}

// Printed English for the kinds' fixed values (as the inspector's, EZD-3124 wording).
const SHEEN: Readonly<Record<ColorSheen, string>> = {
  flat: 'Flat',
  matte: 'Matte',
  eggshell: 'Eggshell',
  satin: 'Satin',
  semi_gloss: 'Semi-gloss',
  gloss: 'Gloss',
};
const PATTERN: Readonly<Record<TileLayoutPattern, string>> = {
  stack: 'Stack',
  offset: 'Offset',
  herringbone: 'Herringbone',
  diagonal: 'Diagonal',
};

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
/** Decimal inches as printed sizes: to the nearest 1/16 inch, whole inches and a fraction ("3\"", "1/8\"", "2 1/2\""). */
export function inchesText(inches: number): string {
  const n = Math.round(inches * 16);
  const whole = Math.floor(n / 16);
  const num = n - whole * 16;
  if (num === 0) return `${whole}"`;
  const g = gcd(num, 16);
  const frac = `${num / g}/${16 / g}`;
  return whole === 0 ? `${frac}"` : `${whole} ${frac}"`;
}
const sizeText = (w: number, h: number) => `${inchesText(w)} x ${inchesText(h)}`;
const filled = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== '';

/**
 * The material and spec of a selection: a color's name, brand, code and sheen; a product image's product name and real
 * size; a tile or plank's name, size, pattern, and grout width and color; a slab's name and real size. A paint brand and
 * code are the spec, not who supplies it.
 */
export function finishMaterialText(s: FinishSelection): string {
  switch (s.kind) {
    case 'color': {
      const spec = [s.data.brand, s.data.code].filter(filled).join(' ');
      return [s.name, spec, s.data.sheen === null ? null : SHEEN[s.data.sheen]].filter(filled).join(', ');
    }
    case 'product_image':
      return `${filled(s.data.productName) ? s.data.productName : s.name}, ${sizeText(s.data.width, s.data.height)}`;
    case 'tile_plank':
      return [
        s.name,
        sizeText(s.data.width, s.data.length),
        PATTERN[s.data.pattern],
        `${inchesText(s.data.groutWidth)} grout ${s.data.groutColor}`,
      ].join(', ');
    case 'stone_slab':
      return `${s.name}, ${sizeText(s.data.width, s.data.height)}`;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The printable part of a stored selection row (id, kind, name, data), or null when it is not a selection the schedule
 * can print. Only the fields FinishSelection names are copied: the link and image path are dropped here.
 */
export function finishSelectionOf(row: { id: string; kind: string; name: string; data: unknown }): FinishSelection | null {
  const d = (typeof row.data === 'object' && row.data !== null ? row.data : {}) as Record<string, unknown>;
  const base = { id: row.id, name: row.name };
  switch (row.kind) {
    case 'color': {
      const sheen = str(d.sheen);
      return {
        ...base,
        kind: 'color',
        data: {
          brand: str(d.brand),
          code: str(d.code),
          sheen: sheen !== null && sheen in SHEEN ? (sheen as ColorSheen) : null,
        },
      };
    }
    case 'product_image': {
      const width = num(d.width);
      const height = num(d.height);
      if (width === null || height === null) return null;
      return { ...base, kind: 'product_image', data: { productName: str(d.productName), width, height } };
    }
    case 'tile_plank': {
      const width = num(d.width);
      const length = num(d.length);
      const groutWidth = num(d.groutWidth);
      const pattern = str(d.pattern);
      const groutColor = str(d.groutColor);
      if (width === null || length === null || groutWidth === null || groutColor === null) return null;
      if (pattern === null || !(pattern in PATTERN)) return null;
      return {
        ...base,
        kind: 'tile_plank',
        data: { width, length, pattern: pattern as TileLayoutPattern, groutWidth, groutColor },
      };
    }
    case 'stone_slab': {
      const width = num(d.width);
      const height = num(d.height);
      if (width === null || height === null) return null;
      return { ...base, kind: 'stone_slab', data: { width, height } };
    }
    default:
      return null;
  }
}

/**
 * The schedule's rows: one per ref whose selection is known, sorted by room name ("No room" last), then surface order,
 * then surface, then material. A ref whose selection cannot be read is left out, as an empty slot is.
 */
export function finishScheduleRows(
  refs: readonly FinishRef[],
  selections: readonly FinishSelection[],
): FinishScheduleRow[] {
  const byId = new Map(selections.map((s) => [lower(s.id), s]));
  const rows: { room: string | null; rank: number; row: FinishScheduleRow }[] = [];
  const seen = new Set<string>();
  for (const r of refs) {
    const s = byId.get(lower(r.selectionId));
    if (s === undefined) continue;
    const row = { room: r.room ?? NO_ROOM, surface: r.surface, material: finishMaterialText(s) };
    // Two selections that print the same in one room's surface list once.
    const key = `${r.roomId === null ? '' : lower(r.roomId)}|${row.surface}|${row.material}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ room: r.room, rank: r.rank, row });
  }
  rows.sort(
    (a, b) =>
      (a.room === null ? 1 : 0) - (b.room === null ? 1 : 0) ||
      byText(a.row.room, b.row.room) ||
      a.rank - b.rank ||
      byText(a.row.surface, b.row.surface) ||
      byText(a.row.material, b.row.material),
  );
  return rows.map((r) => r.row);
}

/** The selection ids a model's finish schedule reads, distinct, sorted. */
export function finishSelectionIds(refs: readonly FinishRef[]): string[] {
  return [...new Set(refs.map((r) => lower(r.selectionId)))].sort();
}
