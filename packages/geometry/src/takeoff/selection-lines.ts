// EZD-3134 (2.5D build spec "Selections and materials > Rules": "Selections carry into the takeoff as material lines
// with area or count"; "Takeoff > Building materials", Tile: "Each tiled zone's area plus waste"; AC-EZD-3134-1 to -4;
// vault/build/assumptions/EZD-3134.md): the Selections group of lines.
// - One zone line per wall face zone (walls/face-zones.ts, EZD-3122 bands and EZD-3123 areas) whose selection is in
//   the map: the zone's net area, SF to the nearest 0.1, in the room along that face.
// - Right after it, when the selection is a tile or plank, a tile line: the same area plus the tile waste from
//   settings (EZD-3106); a waste not entered leaves the total empty, as every other line does.
// - One material line per selection used, in no room: the area of the surfaces wearing it (zones, room floors as their
//   flooring, room ceilings, counters) in SF, or the count of the objects wearing it (cabinet hardware, fixtures,
//   lights) in EA.
// Demo objects are left out (and, in the `new` scope, all but New, EZD-3097). The engine reads only the selection
// names and kinds it is given, never the database, and no line carries a price, a cost or a supplier. A slot naming a
// selection the map does not hold reads as no selection. Pure: no DOM, no Node API.
import { isLightDeviceKind, slotSelection, type ModelObject, type Point } from '../schema';
import { faceZones } from '../walls/face-zones';
import type { WallFaceSide } from '../walls/frame';
import { wallFaceLines, wallLength } from '../walls/wall';
import { takeoffRoomFinder } from './counts';
import { roundTenth, takeoffCounted, type TakeoffOptions, type TakeoffSettings } from './takeoff';

export const TAKEOFF_SELECTION_KINDS = [
  'color',
  'product_image',
  'tile_plank',
  'stone_slab',
] as const;
export type TakeoffSelectionKind = (typeof TAKEOFF_SELECTION_KINDS)[number];
/** A selection as the takeoff reads it: its name and kind only. */
export type TakeoffSelectionInfo = { readonly name: string; readonly kind: TakeoffSelectionKind };
/** The project's selections by id (any case). */
export type TakeoffSelections = Readonly<Record<string, TakeoffSelectionInfo>>;

export const TAKEOFF_SELECTION_ITEMS = [
  'selection_zone',
  'selection_tile',
  'selection_material',
] as const;
export type TakeoffSelectionItem = (typeof TAKEOFF_SELECTION_ITEMS)[number];

export type TakeoffSelectionLine = {
  roomId: string | null;
  roomName: string | null;
  trade: 'selections';
  item: TakeoffSelectionItem;
  // A zone or tile line: `<wall id>:<side>:<band or area id>`; a material line: `<selection id>:sf` or `:ea`.
  key: string;
  // The selection's name, which the line is labelled by.
  name: string;
  unit: 'SF' | 'EA';
  qty: number;
  // Only the tile line has waste (tile); pct null when not entered.
  waste: { material: 'tile'; pct: number | null } | null;
  total: number | null;
  count: null;
  sourceIds: string[];
};

/** What the material lines read from the rest of the takeoff: floor, ceiling and counter areas. */
export type TakeoffSelectionBaseLine = {
  readonly item: string;
  readonly qty: number;
  readonly sourceIds: readonly string[];
};

const SQ_IN_PER_SQ_FT = 144;
// How far off a face the point that finds a zone's room sits.
const FACE_NUDGE_IN = 1;
const key = (id: string) => id.toLowerCase();

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

function lookup(selections: TakeoffSelections): (id: string | null) => {
  id: string;
  info: TakeoffSelectionInfo;
} | null {
  const byId = new Map(Object.entries(selections).map(([id, info]) => [key(id), info]));
  return (id) => {
    if (id === null) return null;
    const info = byId.get(key(id));
    return info === undefined ? null : { id: key(id), info };
  };
}

// The point `by` inches off the `side` face of the wall, `along` inches from its start.
function offFace(wall: Wall, side: WallFaceSide, along: number): Point {
  const face = wallFaceLines(wall.data)[side];
  const len = wallLength(face);
  const t =
    len === 0
      ? { x: 0, y: 0 }
      : { x: (face.end.x - face.start.x) / len, y: (face.end.y - face.start.y) / len };
  // The face's left normal is (-t.y, t.x); the right face looks the other way.
  const by = (side === 'left' ? 1 : -1) * FACE_NUDGE_IN;
  return {
    x: face.start.x + t.x * along - t.y * by,
    y: face.start.y + t.y * along + t.x * by,
  };
}

export function selectionTakeoff(
  objects: readonly ModelObject[],
  selections: TakeoffSelections,
  settings: Pick<TakeoffSettings, 'waste'>,
  opts: TakeoffOptions = {},
  base: readonly TakeoffSelectionBaseLine[] = [],
): TakeoffSelectionLine[] {
  // No selections, no lines: nothing below needs working out (every run of a project with none).
  if (Object.keys(selections).length === 0) return [];
  const counted = takeoffCounted(opts);
  const find = lookup(selections);
  const { roomAt } = takeoffRoomFinder(objects);
  const lineRoom = (r: Room | null) => ({
    roomId: r?.id ?? null,
    roomName: r?.data.attributes.name ?? null,
  });
  const tileWaste = settings.waste.tile;

  // The material lines, in the order their selections are first met.
  type Use = { id: string; name: string; unit: 'SF' | 'EA'; amount: number; ids: string[] };
  const uses = new Map<string, Use>();
  const use = (
    sel: { id: string; info: TakeoffSelectionInfo },
    unit: 'SF' | 'EA',
    amount: number,
    id: string,
  ) => {
    const k = `${sel.id}:${unit.toLowerCase()}`;
    let u = uses.get(k);
    if (u === undefined) {
      u = { id: k, name: sel.info.name, unit, amount: 0, ids: [] };
      uses.set(k, u);
    }
    u.amount += amount;
    if (!u.ids.includes(id)) u.ids.push(id);
  };

  // Zones: each counted wall, left face then right, each zone from the floor up.
  const zoneLines: TakeoffSelectionLine[] = [];
  const doc = { objects: [...objects] };
  for (const wall of objects) {
    if (wall.type !== 'wall' || !counted(wall)) continue;
    for (const side of ['left', 'right'] as const) {
      for (const z of faceZones(doc, wall.id, side) ?? []) {
        const sel = find(z.selectionId);
        if (sel === null) continue;
        const room = roomAt(offFace(wall, side, (z.start + z.end) / 2), wall.data.level);
        const k = `${key(wall.id)}:${side}:${key(z.bandId ?? z.areaId ?? '')}`;
        const sf = z.netAreaSqFt;
        const qty = roundTenth(sf);
        const common = {
          ...lineRoom(room),
          trade: 'selections' as const,
          key: k,
          name: sel.info.name,
          unit: 'SF' as const,
          qty,
          count: null,
          sourceIds: [wall.id],
        };
        zoneLines.push({ ...common, item: 'selection_zone', waste: null, total: qty });
        if (sel.info.kind === 'tile_plank')
          zoneLines.push({
            ...common,
            item: 'selection_tile',
            waste: { material: 'tile', pct: tileWaste },
            total: tileWaste === null ? null : roundTenth((sf * (100 + tileWaste)) / 100),
          });
        use(sel, 'SF', z.netAreaSqIn / SQ_IN_PER_SQ_FT, wall.id);
      }
    }
  }

  // The base lines by their first source (a room's flooring and ceiling lines, a drawn piece's counter line).
  const firstOf = (item: string, id: string) =>
    base.find((l) => l.item === item && l.sourceIds.length > 0 && key(l.sourceIds[0]!) === key(id));
  const mats = (o: ModelObject) =>
    (o.data as { attributes?: { materials?: Record<string, { selectionId: string } | undefined> } })
      .attributes?.materials;
  const counts = (o: { data: { status: string } }) => counted(o);

  // The counter each base-row member of a cabinet run wears: its run's counter selection.
  const runCounter = new Map<string, { id: string; info: TakeoffSelectionInfo }>();
  const widthOf = new Map<string, number>();

  for (const o of objects) {
    switch (o.type) {
      case 'room': {
        if (!counts(o)) break;
        const floor = find(slotSelection(mats(o), 'floor'));
        const f = floor === null ? undefined : firstOf('flooring', o.id);
        if (floor !== null && f !== undefined) use(floor, 'SF', f.qty, o.id);
        const ceiling = find(slotSelection(mats(o), 'ceiling'));
        const c = ceiling === null ? undefined : firstOf('ceiling_area', o.id);
        if (ceiling !== null && c !== undefined) use(ceiling, 'SF', c.qty, o.id);
        break;
      }
      case 'countertop_piece': {
        if (!counts(o)) break;
        const sel = find(slotSelection(mats(o), 'counter'));
        const l = sel === null ? undefined : firstOf('countertop', o.id);
        if (sel !== null && l !== undefined) use(sel, 'SF', l.qty, o.id);
        break;
      }
      case 'cabinet_run': {
        const sel = find(slotSelection(mats(o), 'counter'));
        if (sel !== null) for (const m of o.data.attributes.base) runCounter.set(key(m), sel);
        break;
      }
      case 'cabinet_box': {
        widthOf.set(key(o.id), o.data.attributes.width);
        if (!counts(o)) break;
        const sel = find(slotSelection(mats(o), 'hardware'));
        if (sel !== null) use(sel, 'EA', 1, o.id);
        break;
      }
      case 'fixture': {
        if (!counts(o)) break;
        const sel = find(slotSelection(mats(o), 'body'));
        if (sel !== null) use(sel, 'EA', 1, o.id);
        break;
      }
      case 'device': {
        if (!counts(o) || !isLightDeviceKind(o.data.attributes.kind)) break;
        const sel = find(slotSelection(mats(o), 'body'));
        if (sel !== null) use(sel, 'EA', 1, o.id);
        break;
      }
      default:
        break;
    }
  }

  // A run's counter: each countertop area line (EZD-3101, per room, the counter members no drawn piece covers) shares
  // its area among its members by width, and each member's share goes to its run's counter selection.
  if (runCounter.size > 0)
    for (const l of base) {
      if (l.item !== 'countertop_area') continue;
      const total = l.sourceIds.reduce((s, id) => s + (widthOf.get(key(id)) ?? 0), 0);
      if (total <= 0) continue;
      for (const id of l.sourceIds) {
        const sel = runCounter.get(key(id));
        if (sel !== undefined) use(sel, 'SF', (l.qty * (widthOf.get(key(id)) ?? 0)) / total, id);
      }
    }

  const materialLines: TakeoffSelectionLine[] = [...uses.values()].map((u) => {
    const qty = u.unit === 'SF' ? roundTenth(u.amount) : Math.round(u.amount);
    return {
      roomId: null,
      roomName: null,
      trade: 'selections',
      item: 'selection_material',
      key: u.id,
      name: u.name,
      unit: u.unit,
      qty,
      waste: null,
      total: qty,
      count: null,
      sourceIds: u.ids,
    };
  });
  return [...zoneLines, ...materialLines];
}
