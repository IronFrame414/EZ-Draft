// EZD-217 Build step 4 (vault/plans/EZD-217.md section 3 E1; Decided "Ids", "copyItems", "clipCenter",
// "deleteChanges", "Bearing", "pasteChanges" (1)-(3), "Errors"; Q-0630 row 19; Q-0646 (a); Q-0625 (a)): the model
// changes of Delete, Copy and Paste. Pure; values that fail `parseStoredObject` are skipped, never thrown on.
// EZD-234 Build (AC-EZD-234-3; Q-0704 "a dangling id reads as no appliance"): Delete also removes selected fixtures
// and utility points; a deleted appliance's points stay as they are and read as unlinked. Copy stays walls and
// openings.
// EZD-227 Build (AC-EZD-227-1): Delete removes selected blocking too; deleting its wall leaves it flagged.
// EZD-2044 (Q-0923; AC-EZD-2044-5): deleting a shower head's or handle's wall leaves it flagged where it stands, by the
// same rule.
// EZD-216 (S03 rail Dimension, Text; Q-0685 (a) "Delete skips auto dimensions"): Delete removes selected notes and
// drawn dimensions; an auto dimension stays (it is moved, or hidden with the Dimensions eye). A wall's wall-face
// dimensions go with it through the model store (auto-dimensions.ts, Q-0686 case 2 (a)).
// EZD-516 (S05 Controls "More (…): Duplicate ... Delete"; S05 "Keyboard shortcuts: copy/paste, delete ... as in the
// standard editor"; AC-EZD-516-2; vault/build/assumptions/EZD-516.md Settled "Duplicate (paste rule, one undo step)"):
// a beam set is copied, pasted and deleted too. A pasted set stays on its room's ceiling and is shifted by the paste
// offset, as Move shifts it (moveBeamSet); its centre for the paste rule is the middle of the box around its beams. A
// set whose room is not on the paste floor is skipped.
// EZD-2114 (AC-EZD-2114-2): Delete removes selected duct runs too.
// EZD-3054 (AC-EZD-3054-3): Delete of a cabinet run removes its members and the devices on its sides with it.
import {
  CURRENT_SCHEMA_VERSION,
  beamSetPickShape,
  moveBeamSet,
  blockingHostUpdates,
  numberNewObjects,
  wallFixtureHostUpdates,
  openingHostUpdates,
  parseStoredObject,
  reconcileRooms,
  type ModelObject,
  type RoomObject,
  type NumberHighs,
  type OpeningObject,
  type Point,
  type WallObject,
  type ObjectStatus,
} from '@ezdraft/geometry';
import { createdItemIds } from '@ezdraft/geometry/appliance-items';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Change, Objects } from '../model/patches';
import {
  blockingChange,
  blockingsOn,
  looseChange,
  openingChange,
  openingsOn,
  roomChanges,
  toModelObjects,
  wallEditChanges,
  wallFixturesOn,
} from '../tools/model-changes';

export type ClipItem = { readonly id: string; readonly value: ObjectValue };

const X_AXIS: Point = { x: 1, y: 0 };

function parse(id: string, value: ObjectValue): ModelObject | null {
  const r = parseStoredObject({
    id,
    type: value.type,
    schema_version: value.schemaVersion,
    data: value.data,
  });
  return r.ok ? r.object : null;
}

const wallsIn = (models: readonly ModelObject[]): WallObject[] =>
  models.filter((o): o is WallObject => o.type === 'wall');

const COPY_TYPES: ReadonlySet<string> = new Set(['wall', 'opening', 'beam']);
const DELETE_TYPES: ReadonlySet<string> = new Set([
  'wall',
  'opening',
  'fixture',
  'utility_point',
  'tile_shower', // EZD-226
  'blocking', // EZD-227
  'pin', // EZD-220: its source_file row is kept (03c:15)
  'dimension', // EZD-216: drawn ones only (isAutoDimension)
  'text', // EZD-216
  'revision_cloud', // EZD-232 (Q-0200 "clouds can also be added or removed by hand")
  'beam', // EZD-516
  'pool', // EZD-659 (AC-EZD-659-3): deletes like a fixture
  'valve', // EZD-662: deletes like a utility point
  'stair', // EZD-645 (AC-EZD-645-3): deletes like a fixture
  'guard', // EZD-647: a guard, ramp or loft deletes like a fixture
  'ramp',
  'loft',
  'fireplace', // EZD-653 (AC-EZD-653-3): deletes like a fixture
  'duct_run', // EZD-2114 (AC-EZD-2114-2): its equipment and register stay
  'room_line', // EZD-3060 (AC-EZD-3060-1): the rooms it split or closed are found again without it
  'cabinet_run', // EZD-3054 (AC-EZD-3054-3): its members and run side devices go with it (runHostedIds)
  // EZD-2241 (AC-EZD-2241-3): a cabinet box no run lists (the Cabinet tool's, EZD-3057), with the items an appliance
  // space's placing created; a run's members are removed on the cabinet screen (cabinetDeleteChanges), as before.
  'cabinet_box',
]);

type HostRef = { kind?: unknown; runId?: unknown };
const hostRefOf = (v: ObjectValue): HostRef | null => {
  const h = (v.data.geometry as { host?: unknown } | undefined)?.host;
  return typeof h === 'object' && h !== null ? (h as HostRef) : null;
};

/**
 * EZD-3054 (ticket record "Moving or rotating the run carries the device with it"; AC-EZD-3054-3): what a deleted
 * cabinet run takes with it in the same change set: the members in its base and upper rows or hosted on it, and the
 * devices hosted on one of its sides (run_side). Ids not already among `gone`.
 */
function runHostedIds(objects: Objects, runIds: readonly string[], gone: ReadonlySet<string>): string[] {
  const runs = new Set(runIds.map((id) => id.toLowerCase()));
  if (runs.size === 0) return [];
  const listed = new Set<string>();
  for (const id of runIds) {
    const a = (objects.get(id)?.data.attributes ?? {}) as { base?: unknown; upper?: unknown };
    for (const row of [a.base, a.upper])
      if (Array.isArray(row)) for (const m of row) if (typeof m === 'string') listed.add(m.toLowerCase());
  }
  const out: string[] = [];
  for (const [id, v] of objects) {
    const key = id.toLowerCase();
    if (gone.has(key)) continue;
    const h = hostRefOf(v);
    const onRun =
      h !== null &&
      typeof h.runId === 'string' &&
      runs.has(h.runId.toLowerCase()) &&
      ((v.type === 'device' && h.kind === 'run_side') || (v.type !== 'device' && h.kind === 'run'));
    if (onRun || (v.type !== 'device' && listed.has(key))) out.push(id);
  }
  return out;
}

// EZD-2241: the members some run lists in its base or upper row (lower-cased ids).
function runListedIds(objects: Objects): Set<string> {
  const out = new Set<string>();
  for (const [, v] of objects) {
    if (v.type !== 'cabinet_run') continue;
    const a = (v.data.attributes ?? {}) as { base?: unknown; upper?: unknown };
    for (const row of [a.base, a.upper])
      if (Array.isArray(row)) for (const m of row) if (typeof m === 'string') out.add(m.toLowerCase());
  }
  return out;
}

// EZD-3038b: a stored object's status, and the same object marked demo.
const statusOf = (objects: Objects, id: string): unknown =>
  objects.get(id)?.data.status;

function demoChange(objects: Objects, id: string): Change {
  const v = objects.get(id)!;
  return { id, value: { ...v, data: { ...v.data, status: 'demo' } } };
}

// EZD-216 (Q-0685 (a)): an auto dimension is never deleted by Delete.
const isAutoDimension = (v: ObjectValue): boolean =>
  v.type === 'dimension' &&
  typeof v.data.attributes === 'object' &&
  v.data.attributes !== null &&
  (v.data.attributes as { auto?: unknown }).auto != null;

export function copyItems(objects: Objects, level: string, ids: readonly string[]): ClipItem[] {
  return itemsOf(objects, level, ids, COPY_TYPES);
}

function itemsOf(
  objects: Objects,
  level: string,
  ids: readonly string[],
  types: ReadonlySet<string>,
): ClipItem[] {
  const lvl = level.toLowerCase();
  const byLower = new Map<string, string>();
  for (const id of objects.keys()) byLower.set(id.toLowerCase(), id);
  const seen = new Set<string>();
  const out: ClipItem[] = [];
  for (const id of ids) {
    const lower = id.toLowerCase();
    const key = byLower.get(lower);
    if (key === undefined || seen.has(lower)) continue;
    const value = objects.get(key)!;
    if (!types.has(value.type)) continue;
    const l = value.data.level;
    if (typeof l !== 'string' || l.toLowerCase() !== lvl) continue;
    seen.add(lower);
    out.push({ id: key, value });
  }
  return out;
}

type BeamObject = Extract<ModelObject, { type: 'beam' }>;

// EZD-516: the room a beam set sits on, among `objects`; null when it is not there.
function beamRoom(objects: Objects, beam: BeamObject): RoomObject | null {
  const want = beam.data.geometry.roomId.toLowerCase();
  for (const [id, value] of objects) {
    if (id.toLowerCase() !== want || value.type !== 'room') continue;
    const o = parse(id, value);
    return o !== null && o.type === 'room' ? o : null;
  }
  return null;
}

// `objects`, when given, lets a beam set count through its room (EZD-516).
export function clipCenter(clip: readonly ClipItem[], objects?: Objects): Point | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (p: Point) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const item of clip) {
    const o = parse(item.id, item.value);
    if (o === null) continue;
    if (o.type === 'wall') {
      add(o.data.geometry.start);
      add(o.data.geometry.end);
    } else if (o.type === 'opening') {
      add(o.data.geometry.center);
    } else if (o.type === 'beam' && objects !== undefined) {
      const room = beamRoom(objects, o);
      const shape = room === null ? null : beamSetPickShape(o.data, room.data);
      if (shape !== null && shape.kind === 'quad') shape.points.forEach(add);
    }
  }
  if (minX === Infinity) return null;
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

export function deleteChanges(
  objects: Objects,
  level: string,
  ids: readonly string[],
  newId: () => string,
  // EZD-214: rooms the delete makes take the phase view's status.
  // EZD-3038b: the status new work takes; 'new' (the original layout is set) also means an existing target is not
  // removed but marked demo.
  roomStatus: ObjectStatus = 'existing',
): Change[] {
  const listed = runListedIds(objects);
  const targets = itemsOf(objects, level, ids, DELETE_TYPES)
    .filter((i) => !isAutoDimension(i.value))
    .filter((i) => i.value.type !== 'cabinet_box' || !listed.has(i.id.toLowerCase()))
    .map((i) => i.id);
  if (targets.length === 0) return [];
  // EZD-3034 (AC-EZD-3034-2; build spec "Model data > Device and fixture" sourceCabinetId): an appliance takes the items
  // its placing created (on any floor: its circuit sits on its panel's) with it, in the same edit.
  const created = createdItemIds(objects, targets).filter(
    (id) => !targets.some((t) => t.toLowerCase() === id.toLowerCase()),
  );
  targets.push(...created);
  // EZD-3038b (decision row 2, Josh 2026-12-19; AC-EZD-3038b-1): once the original layout is set, deleting an existing
  // object marks it demo; it stays in the model (its room, hosted items and host are unchanged) and new or demo
  // objects are removed as before. While it is not set or reopened, every target is removed.
  const demo = roomStatus === 'new' ? targets.filter((id) => statusOf(objects, id) === 'existing') : [];
  const demoed = new Set(demo.map((id) => id.toLowerCase()));
  const removed = targets.filter((id) => !demoed.has(id.toLowerCase()));
  // EZD-3054: a removed run's members and run side devices go in the same change set (one undo step).
  removed.push(
    ...runHostedIds(
      objects,
      removed.filter((id) => objects.get(id)?.type === 'cabinet_run'),
      new Set(targets.map((id) => id.toLowerCase())),
    ),
  );
  // EZD-2241: the created items of the members a removed run took with it, and the runs that lose a removed box.
  const gone0 = new Set(removed.map((id) => id.toLowerCase()));
  removed.push(...createdItemIds(objects, removed).filter((id) => !gone0.has(id.toLowerCase())));
  if (removed.length === 0) return demo.map((id) => demoChange(objects, id));
  const gone = new Set(removed.map((id) => id.toLowerCase()));
  const before = toModelObjects(objects, level);
  // EZD-3060: a deleted room line no longer bounds a room, as a deleted wall does not.
  const next = before.filter(
    (o) => !((o.type === 'wall' || o.type === 'room_line') && gone.has(o.id.toLowerCase())),
  );
  const rooms = roomChanges(reconcileRooms(next, level, newId, roomStatus));
  const host = openingHostUpdates({
    level,
    walls: wallsIn(next),
    previousWalls: wallsIn(before),
    openings: openingsOn(objects, level).filter((o) => !gone.has(o.id.toLowerCase())),
  });
  const blocks = blockingHostUpdates({
    level,
    walls: wallsIn(next),
    previousWalls: wallsIn(before),
    blockings: blockingsOn(objects, level).filter((o) => !gone.has(o.id.toLowerCase())),
  });
  const flagged = wallFixtureHostUpdates({
    walls: wallsIn(next),
    previousWalls: wallsIn(before),
    fixtures: wallFixturesOn(objects, level).filter((o) => !gone.has(o.id.toLowerCase())),
  });
  return [
    ...demo.map((id) => demoChange(objects, id)),
    ...removed.map((id): Change => ({ id, value: null })),
    ...rooms,
    ...host.map(openingChange),
    ...blocks.map(blockingChange),
    ...flagged.map(looseChange),
  ];
}

// Unit start->end direction of a wall; null when it has no length.
function unitDirection(w: WallObject): Point | null {
  const { start, end } = w.data.geometry;
  const L = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(L > 0) || !Number.isFinite(L)) return null;
  return { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
}

// A stored point moved by `d`; anything that is not a point is left for `parseStoredObject` to refuse.
function shift(p: unknown, d: Point): unknown {
  if (typeof p !== 'object' || p === null) return p;
  const q = p as { x?: unknown; y?: unknown };
  return typeof q.x === 'number' && typeof q.y === 'number'
    ? { ...q, x: q.x + d.x, y: q.y + d.y }
    : p;
}

type Rec = Record<string, unknown>;

export function pasteChanges(
  objects: Objects,
  level: string,
  clip: readonly ClipItem[],
  at: Point,
  newId: () => string,
  highs: NumberHighs,
  // EZD-214: pasted objects keep their copied status (05 Q-0630 row 19); rooms the paste makes take the view's.
  roomStatus: ObjectStatus = 'existing',
): { changes: Change[]; ids: string[] } {
  const none = { changes: [], ids: [] };
  if (clip.length === 0 || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return none;
  const center = clipCenter(clip, objects);
  if (center === null) return none;
  const delta = { x: at.x - center.x, y: at.y - center.y };
  const newIds = clip.map(() => newId());

  const byLower = new Map<string, string>();
  for (const id of objects.keys()) byLower.set(id.toLowerCase(), id);
  const copiedWalls = new Map<string, string>();
  clip.forEach((item, i) => {
    if (item.value.type === 'wall') copiedWalls.set(item.id.toLowerCase(), newIds[i]!);
  });

  const oldHostAxis = (hostId: string): Point | null => {
    const key = byLower.get(hostId.toLowerCase());
    if (key === undefined) return null;
    const o = parse(key, objects.get(key)!);
    return o !== null && o.type === 'wall' ? unitDirection(o) : null;
  };

  const pasted: (ModelObject | null)[] = clip.map((item, i) => {
    const type = item.value.type;
    if (type !== 'wall' && type !== 'opening') return null;
    const data = structuredClone(item.value.data) as Rec;
    data.level = level;
    const geometry = data.geometry as Rec | undefined;
    if (typeof geometry !== 'object' || geometry === null) return null;
    if (type === 'wall') {
      geometry.start = shift(geometry.start, delta);
      geometry.end = shift(geometry.end, delta);
    } else {
      geometry.center = shift(geometry.center, delta);
      const hostId = geometry.hostWallId;
      const copied = typeof hostId === 'string' ? copiedWalls.get(hostId.toLowerCase()) : undefined;
      if (copied !== undefined) {
        geometry.hostWallId = copied;
        geometry.axis = null;
      } else {
        const own = geometry.axis as Point | null | undefined;
        geometry.hostWallId = null;
        geometry.axis = (typeof hostId === 'string' ? oldHostAxis(hostId) : null) ?? own ?? X_AXIS;
        // EZD-3005: an opening with no host wall has offset null (a copied host keeps it: the wall moved with it).
        if (geometry.offset !== undefined) geometry.offset = null;
      }
    }
    return parse(newIds[i]!, { ...item.value, data });
  });

  const walls = pasted.filter((o): o is WallObject => o !== null && o.type === 'wall');
  const openings = numberNewObjects(
    pasted.filter((o): o is OpeningObject => o !== null && o.type === 'opening'),
    highs,
  ).objects;
  // EZD-516: the beam sets, each on its own room when that room is on this floor.
  const beams: BeamObject[] = [];
  clip.forEach((item, i) => {
    if (item.value.type !== 'beam') return;
    const o = parse(item.id, item.value);
    if (o === null || o.type !== 'beam') return;
    const room = beamRoom(objects, o);
    if (room === null || room.data.level.toLowerCase() !== level.toLowerCase()) return;
    const next = parse(newIds[i]!, {
      ...item.value,
      data: { ...moveBeamSet(o.data, delta), level } as unknown as Record<string, unknown>,
    });
    if (next !== null && next.type === 'beam') beams.push(next);
  });
  if (walls.length === 0 && openings.length === 0 && beams.length === 0) return none;

  const temp = new Map(objects);
  for (const o of openings) temp.set(o.id, openingChange(o).value!);

  let changes: Change[];
  if (walls.length > 0) {
    changes = wallEditChanges(temp, level, walls, newId, highs, roomStatus);
  } else {
    const levelWalls = wallsIn(toModelObjects(objects, level));
    changes = openingHostUpdates({
      level,
      walls: levelWalls,
      previousWalls: levelWalls,
      openings: openingsOn(temp, level),
    }).map(openingChange);
  }
  const inResult = new Set(changes.map((c) => c.id.toLowerCase()));
  for (const o of openings) {
    if (!inResult.has(o.id.toLowerCase())) changes.push(openingChange(o));
  }
  for (const b of beams)
    changes.push({
      id: b.id,
      value: {
        type: 'beam',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: b.data as unknown as Record<string, unknown>,
      },
    });
  const kept = new Set([...walls, ...openings, ...beams].map((o) => o.id));
  return { changes, ids: newIds.filter((id) => kept.has(id)) };
}
