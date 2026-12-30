// Wall and room edits as model changes (EZD-210a; vault/plans/EZD-210a.md section 3 C10-C14, Decided
// "toModelObjects", "wallEditChanges", "wallChange / roomChanges"; P120b `Change`; P205a `reconcileRooms`). Pure.
// EZD-294 Build step 13 (vault/plans/EZD-294.md Decided "wallEditChanges numbers"; Q-0625 (a); AC-EZD-294-3).
// EZD-204b Build step 7 (vault/plans/EZD-204b.md Decided "wallEditChanges"; AC-EZD-204-12): every wall edit appends
// the opening host updates of its level, in the same edit (one undo step).
// EZD-212b (vault/plans/EZD-212b.md D6).
// EZD-234 Build (S03 Move, Fixtures; 09e:7): moved fixtures and utility points are written in the same edit.
// EZD-227 Build (AC-EZD-227-1; S03:152): every wall edit also appends the blocking host updates of its level, and a
// moved blocking is written with its re-hosting, in the same edit.
// EZD-505 (S05 "Beams in a set move as a set"): a moved beam set is written in the same edit.
// EZD-216: the dimension and note changes (dimensionChange, textChange) and a level's dimensions and notes.
// EZD-743 (AC-EZD-743-2): a level's equipment, registers and duct runs (mechanicalOn); moved ones are written in the
// same edit, with every duct run whose end is on a moved hvac object following it (ductRunFollow).
// EZD-2044 (Q-0923; AC-EZD-2044-5): every wall edit also carries the shower heads and handles on a changed wall with
// it (wallFixtureHostUpdates), in the same edit; a moved one is written once, as the move put it.
// EZD-3034 (AC-EZD-3034-4; build spec "Model data > Device and fixture" sourceCabinetId): a moved appliance's created
// devices and utility points follow it by the same amount (createdItemsFollow), in the same edit.
// EZD-3060 (AC-EZD-3060-1, -2): a drawn room line and the rooms it splits or closes, in one edit (roomLineChanges).
import {
  type DimensionObject,
  type TextObject,
  type RevisionCloudData,
  type DuctRunData,
  blockingHostUpdates,
  ductRunFollow,
  isWallFixture,
  wallFixtureHostUpdates,
  CURRENT_SCHEMA_VERSION,
  numberNewObjects,
  objectNumber,
  openingHostUpdates,
  parseStoredObject,
  raiseNumberHighs,
  reconcileRooms,
  withObjectNumber,
  type BlockingObject,
  type FixtureObject,
  type ModelObject,
  type NumberHighs,
  type OpeningObject,
  type TileShowerObject,
  type RoomObject,
  type RoomReconcile,
  type RoomLineData,
  type UtilityPointObject,
  type WallObject,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import { createdItemsFollow } from '@ezdraft/geometry/appliance-items';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Change, Objects } from '../model/patches';
import { toModelObjects } from './object-change';

// EZD-2212: newObjectId, toModelObjects and dimensionChange live in object-change.ts, so the editor's first download
// holds them without the edit builders below; they are still exported from here.
export { dimensionChange, newObjectId, toModelObjects } from './object-change';

export function wallChange(wall: WallObject): Change {
  return {
    id: wall.id,
    value: {
      type: 'wall',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: wall.data as unknown as Record<string, unknown>,
    },
  };
}

const roomChange = (room: RoomObject): Change => ({
  id: room.id,
  value: {
    type: 'room',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: room.data as unknown as Record<string, unknown>,
  },
});

export function openingsOn(objects: Objects, level: string): OpeningObject[] {
  const lvl = level.toLowerCase();
  const out: OpeningObject[] = [];
  for (const [id, v] of objects) {
    const keep =
      v.type === 'opening' &&
      typeof v.data.level === 'string' &&
      v.data.level.toLowerCase() === lvl;
    if (!keep) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && r.object.type === 'opening') out.push(r.object);
  }
  return out;
}

// EZD-505: the beam sets of a level, which Move and Select drags move whole.
export function beamsOn(objects: Objects, level: string): ModelObject[] {
  const lvl = level.toLowerCase();
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'beam') continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && r.object.type === 'beam') out.push(r.object);
  }
  return out;
}

// EZD-227: the blocking of a level.
export function blockingsOn(objects: Objects, level: string): BlockingObject[] {
  const lvl = level.toLowerCase();
  const out: BlockingObject[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'blocking') continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && r.object.type === 'blocking') out.push(r.object);
  }
  return out;
}

export const blockingChange = (o: BlockingObject): Change => ({
  id: o.id,
  value: {
    type: 'blocking',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

// EZD-659 (AC-EZD-659-3): a pool or spa is loose too, so Move and Select drags move it as a fixture.
type PoolObject = Extract<ModelObject, { type: 'pool' }>;
// EZD-645 (AC-EZD-645-3): a stair is loose too, so it moves as a fixture.
type StairObject = Extract<ModelObject, { type: 'stair' }>;
// EZD-653 (AC-EZD-653-3): a fireplace is loose too, so it moves as a fixture.
type FireplaceObject = Extract<ModelObject, { type: 'fireplace' }>;
export type LooseObject =
  | FixtureObject
  | UtilityPointObject
  | TileShowerObject
  | PoolObject
  | StairObject
  | FireplaceObject
  // EZD-647 (AC-EZD-647-1, -2, -3): a guard, ramp or loft is loose too, so it moves as a fixture.
  | Extract<ModelObject, { type: 'guard' | 'ramp' | 'loft' }>
  // EZD-662: a valve is loose too, so it moves as a utility point.
  | Extract<ModelObject, { type: 'valve' }>;

const LOOSE_TYPES: ReadonlySet<string> = new Set([
  'fixture',
  'utility_point',
  'tile_shower',
  'pool',
  'stair',
  'fireplace',
  'guard',
  'ramp',
  'loft',
  'valve',
]);
const isLooseObject = (o: ModelObject): o is LooseObject => LOOSE_TYPES.has(o.type);

// EZD-234: the fixtures and utility points of a level. EZD-226: and its tile showers.
export function looseOn(objects: Objects, level: string): LooseObject[] {
  const lvl = level.toLowerCase();
  const out: LooseObject[] = [];
  for (const [id, v] of objects) {
    if (!LOOSE_TYPES.has(v.type)) continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && isLooseObject(r.object)) out.push(r.object);
  }
  return out;
}

// EZD-2044: the shower heads and handles of a level.
export function wallFixturesOn(objects: Objects, level: string): FixtureObject[] {
  return looseOn(objects, level).filter(
    (o): o is FixtureObject => o.type === 'fixture' && isWallFixture(o),
  );
}

export const looseChange = (o: LooseObject): Change => ({
  id: o.id,
  value: {
    type: o.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

export const openingChange = (o: OpeningObject): Change => ({
  id: o.id,
  value: {
    type: 'opening',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

// EZD-216: the dimensions and notes of a level.
export function annotationsOn(objects: Objects, level: string): (DimensionObject | TextObject)[] {
  const lvl = level.toLowerCase();
  const out: (DimensionObject | TextObject)[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'dimension' && v.type !== 'text') continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok && (r.object.type === 'dimension' || r.object.type === 'text'))
      out.push(r.object as DimensionObject | TextObject);
  }
  return out;
}

// EZD-743: the equipment, registers (hvac) and duct runs of a level.
export function mechanicalOn(objects: Objects, level: string): ModelObject[] {
  const lvl = level.toLowerCase();
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'hvac' && v.type !== 'duct_run') continue;
    if (typeof v.data.level !== 'string' || v.data.level.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

// EZD-743: a duct run, written as it is.
export const ductRunChange = (o: { id: string; type: 'duct_run'; data: DuctRunData }): Change => ({
  id: o.id,
  value: {
    type: 'duct_run',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

// EZD-743 (AC-EZD-743-2): the duct runs of the level whose ends sit on a moved hvac object, each end shifted as far as
// its object's centre moved. Runs moved themselves are left as they were moved.
function ductFollowChanges(
  objects: Objects,
  level: string,
  changed: readonly ModelObject[],
): Change[] {
  const before = new Map<string, Point>();
  for (const [id, v] of objects) {
    if (v.type !== 'hvac') continue;
    const c = (v.data as { geometry?: { center?: Point } }).geometry?.center;
    if (c !== undefined) before.set(id.toLowerCase(), c);
  }
  const moved = new Map<string, Point>();
  for (const o of changed) {
    if (o.type !== 'hvac') continue;
    const was = before.get(o.id.toLowerCase());
    if (was === undefined) continue;
    const c = o.data.geometry.center;
    moved.set(o.id.toLowerCase(), { x: c.x - was.x, y: c.y - was.y });
  }
  if (moved.size === 0) return [];
  const skip = new Set(changed.filter((o) => o.type === 'duct_run').map((o) => o.id.toLowerCase()));
  const runs = mechanicalOn(objects, level).filter(
    (o): o is Extract<ModelObject, { type: 'duct_run' }> => o.type === 'duct_run',
  );
  return ductRunFollow(runs, moved, skip).map(ductRunChange);
}

// EZD-232: a revision cloud, written as it is.
export const revisionCloudChange = (o: {
  id: string;
  type: 'revision_cloud';
  data: RevisionCloudData;
}): Change => ({
  id: o.id,
  value: {
    type: 'revision_cloud',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

export const textChange = (o: TextObject): Change => ({
  id: o.id,
  value: {
    type: 'text',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});

export function roomChanges(rec: RoomReconcile): Change[] {
  return [
    ...rec.create.map(roomChange),
    ...rec.update.map(roomChange),
    ...rec.delete.map((id): Change => ({ id, value: null })),
  ];
}

// EZD-3060: a new room line, written as it is, with the level's rooms found again from its walls and room lines
// (EZD-3026), in one edit (one undo step). Rooms it makes take `roomStatus`, as a wall edit's do.
export function roomLineChanges(
  objects: Objects,
  id: string,
  data: RoomLineData,
  newId: () => string,
  roomStatus: ObjectStatus = 'existing',
): Change[] {
  const line: Change = {
    id,
    value: {
      type: 'room_line',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: data as unknown as Record<string, unknown>,
    },
  };
  const next = toModelObjects(objects, data.level);
  next.push({ id, type: 'room_line', data } as ModelObject);
  return [line, ...roomChanges(reconcileRooms(next, data.level, newId, roomStatus))];
}

export function wallEditChanges(
  objects: Objects,
  level: string,
  walls: readonly WallObject[],
  newId: () => string,
  highs: NumberHighs,
  // EZD-214 (05 Q-0664): rooms this edit makes take the phase view's status; Existing when not given.
  roomStatus: ObjectStatus = 'existing',
): Change[] {
  if (walls.length === 0) return [];
  // EZD-294 Decided "wallEditChanges numbers": a wall already in the model keeps its stored number; a new wall
  // gets the highest + 1 of `highs` and the model's walls.
  const stored = new Map<string, ObjectValue>();
  for (const [id, v] of objects) stored.set(id.toLowerCase(), v);
  let running = raiseNumberHighs(highs, objects.values());
  const numbered = walls.map((w) => {
    const s = stored.get(w.id.toLowerCase());
    if (s === undefined) {
      const r = numberNewObjects([w], running);
      running = r.highs;
      return r.objects[0];
    }
    const n = objectNumber(s);
    return n === null ? w : withObjectNumber(w, n);
  });
  const next = toModelObjects(objects, level);
  const previousWalls = next.filter((o): o is WallObject => o.type === 'wall');
  for (const w of numbered) {
    const i = next.findIndex((o) => o.id.toLowerCase() === w.id.toLowerCase());
    if (i >= 0) next[i] = w;
    else next.push(w);
  }
  const rec = reconcileRooms(next, level, newId, roomStatus);
  const nextWalls = next.filter((o): o is WallObject => o.type === 'wall');
  const hosts = openingHostUpdates({
    level,
    walls: nextWalls,
    previousWalls,
    openings: openingsOn(objects, level),
  });
  const blocks = blockingHostUpdates({
    level,
    walls: nextWalls,
    previousWalls,
    blockings: blockingsOn(objects, level),
  });
  const carried = wallFixtureHostUpdates({
    walls: nextWalls,
    previousWalls,
    fixtures: wallFixturesOn(objects, level),
  });
  return [
    ...numbered.map(wallChange),
    ...roomChanges(rec),
    ...hosts.map(openingChange),
    ...blocks.map(blockingChange),
    ...carried.map(looseChange),
  ];
}

// EZD-212b D6: one Move as one edit (one undo step). Walls go through `wallEditChanges`; moved openings are written
// with their re-hosting, and a door moved off every wall is flagged. EZD-234: moved fixtures and utility points
// follow. EZD-602: and moved electrical devices.
export function moveEditChanges(
  objects: Objects,
  level: string,
  changed: readonly ModelObject[],
  newId: () => string,
  highs: NumberHighs,
  roomStatus: ObjectStatus = 'existing',
): Change[] {
  if (changed.length === 0) return [];
  const loose = changed.filter(isLooseObject).map(looseChange);
  const beams: Change[] = changed.flatMap((o) =>
    // EZD-216: moved dimensions (their offset) and notes (their position) are written as they are.
    // EZD-743: and moved equipment, registers and duct runs.
    o.type === 'beam' ||
    o.type === 'device' ||
    o.type === 'dimension' ||
    o.type === 'text' ||
    o.type === 'hvac' ||
    o.type === 'duct_run'
      ? [
          {
            id: o.id,
            value: {
              type: o.type,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              data: o.data as unknown as Record<string, unknown>,
            },
          },
        ]
      : [],
  );
  const blocks = changed.filter((o): o is BlockingObject => o.type === 'blocking');
  const looseIds = new Set(loose.map((c) => c.id.toLowerCase()));
  const base = wallAndOpeningMoves(objects, level, changed, newId, highs, blocks, roomStatus).filter(
    (c) => !looseIds.has(c.id.toLowerCase()),
  );
  return [
    ...base,
    ...blockingMoves(objects, level, blocks, base),
    ...loose,
    ...beams,
    ...ductFollowChanges(objects, level, changed),
    ...createdFollowChanges(objects, level, changed),
  ];
}

// The types the follow reads: the moved fixtures, their created devices and points, and the walls devices sit on.
const FOLLOW_TYPES: ReadonlySet<string> = new Set(['wall', 'fixture', 'device', 'utility_point']);

// EZD-3034: the created items of moved appliances, each moved as its appliance moved. Items moved themselves are left
// as they were moved.
function createdFollowChanges(
  objects: Objects,
  level: string,
  changed: readonly ModelObject[],
): Change[] {
  if (!changed.some((o) => o.type === 'fixture')) return [];
  const skip = new Set(changed.map((o) => o.id.toLowerCase()));
  const lvl = level.toLowerCase();
  const before: ModelObject[] = [];
  for (const [id, v] of objects) {
    if (!FOLLOW_TYPES.has(v.type)) continue;
    if (String((v.data as { level?: unknown }).level).toLowerCase() !== lvl) continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) before.push(r.object);
  }
  return createdItemsFollow(before, changed, skip).map((o) => ({
    id: o.id,
    value: {
      type: o.type,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: o.data as unknown as Record<string, unknown>,
    },
  }));
}

// EZD-227: each moved blocking, re-hosted against the walls after the move, unless the wall edit already wrote it.
function blockingMoves(
  objects: Objects,
  level: string,
  blocks: readonly BlockingObject[],
  base: readonly Change[],
): Change[] {
  if (blocks.length === 0) return [];
  const inBase = new Set(base.map((c) => c.id.toLowerCase()));
  const walls = new Map<string, WallObject>();
  for (const w of toModelObjects(objects, level))
    if (w.type === 'wall') walls.set(w.id.toLowerCase(), w);
  const previousWalls = [...walls.values()];
  for (const c of base) {
    if (c.value === null || c.value.type !== 'wall') continue;
    const r = parseStoredObject({
      id: c.id,
      type: 'wall',
      schema_version: c.value.schemaVersion,
      data: c.value.data,
    });
    if (r.ok && r.object.type === 'wall') walls.set(c.id.toLowerCase(), r.object);
  }
  const hosted = blockingHostUpdates({
    level,
    walls: [...walls.values()],
    previousWalls,
    blockings: blocks,
  });
  const hostOf = new Map(hosted.map((h) => [h.id.toLowerCase(), h]));
  return blocks
    .filter((b) => !inBase.has(b.id.toLowerCase()))
    .map((b) => blockingChange(hostOf.get(b.id.toLowerCase()) ?? b));
}

function wallAndOpeningMoves(
  objects: Objects,
  level: string,
  changed: readonly ModelObject[],
  newId: () => string,
  highs: NumberHighs,
  blocks: readonly BlockingObject[] = [],
  roomStatus: ObjectStatus = 'existing',
): Change[] {
  const walls = changed.filter((o): o is WallObject => o.type === 'wall');
  const openings = changed.filter((o): o is OpeningObject => o.type === 'opening');
  if (walls.length === 0 && openings.length === 0) return [];
  const next = new Map<string, ObjectValue>(objects);
  const keyOf = new Map<string, string>();
  for (const id of next.keys()) keyOf.set(id.toLowerCase(), id);
  for (const o of [...openings, ...blocks]) {
    next.set(keyOf.get(o.id.toLowerCase()) ?? o.id, {
      type: o.type,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: o.data as unknown as Record<string, unknown>,
    });
  }
  if (walls.length > 0) {
    const base = wallEditChanges(next, level, walls, newId, highs, roomStatus);
    const inBase = new Set(base.map((c) => c.id.toLowerCase()));
    return [...base, ...openings.filter((o) => !inBase.has(o.id.toLowerCase())).map(openingChange)];
  }
  const levelWalls = toModelObjects(objects, level).filter(
    (o): o is WallObject => o.type === 'wall',
  );
  const hosts = openingHostUpdates({
    level,
    walls: levelWalls,
    previousWalls: levelWalls,
    openings: openingsOn(next, level),
  });
  const hostOf = new Map(hosts.map((h) => [h.id.toLowerCase(), h]));
  const own = new Set(openings.map((o) => o.id.toLowerCase()));
  return [
    ...openings.map((o) => openingChange(hostOf.get(o.id.toLowerCase()) ?? o)),
    ...hosts.filter((h) => !own.has(h.id.toLowerCase())).map(openingChange),
  ];
}
