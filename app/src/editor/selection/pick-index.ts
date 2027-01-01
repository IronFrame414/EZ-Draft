// EZD-208a Build step 7 (vault/plans/EZD-208a.md section 3 A8-A9; section 1 R1, R17; Q-0630 rows 7, 8; 11 rule 4):
// the walls and openings a click or a box can select on the open floor, on the EZD-206 spatial index (one query per
// pick, never a scan), kept current per changed object and per opening hosted on a changed wall.
// EZD-234 Build (S03 Fixtures, Select): fixtures and utility points pick too, each by its own shape.
// EZD-226 Build: tile showers pick by their footprint.
// EZD-227 Build: blocking picks by its outline and, like an opening, is re-placed when its host wall changes.
// EZD-218 (AC-EZD-218-5; Q-0630 row 8; S03 Canvas "Repeated click"): rooms pick too, after every other object: a
// click takes walls, openings and fixtures as before (under the cursor, else within the tolerance), then the rooms
// that hold the point, smallest first, so a repeated click cycles outward to the room and a wall keeps its capture
// from inside a room. Box select and Select all take rooms.
// EZD-229 (AC-EZD-229-2): the existing details pick too, each by the shape it shares with a fixture, room or utility
// point.
// EZD-215 (AC-EZD-215-3, -4): an engineer note whose letter is not on file picks by the box around its triangle, so a
// note left by a deleted wall can be selected and its form opened; a note with the letter on file is not drawn and
// does not pick.
// EZD-505 (S05 Controls "Select", "Canvas drag on object"): a beam set picks by the box around its beams, worked out
// from its room, so like an opening on its host wall it is re-placed when its room changes.
// EZD-510 (S05 Controls "Select"; AC-EZD-510-1): a switching zone picks by its own outline while its room is there, so
// its inspector can turn the dimmer on or off; like a beam set it is held by its room.
// EZD-511 (S05 Controls "Acoustical grid ... set direction and start point"; vault/build/assumptions.md EZD-511
// "Selecting a grid"): an ACT grid picks by the box around its start mark, so a click elsewhere in the room still
// picks the room; like a beam set it is held by its room.
// EZD-513 (S05 Controls "Select"; AC-EZD-513-1, -2): a tray, coffer or crown picks by its outline as a soffit does,
// and a ceiling tag at its point as a utility point does.
// EZD-216 (S03 canvas "Double-click | Edits the object in place (e.g. dimension text, text ...)"; S03 rail Dimension
// "then adjustable"; AC-EZD-216-3, -4): a dimension picks by the band along its line (its text's height each side), or
// for an angular one the box around its arc and text; a note by the box its lines take. Their sizes are the plan's
// paper-size text at the plan scale (`annotation`). A dimension reads the walls and rooms it measures, so a wall or
// room change places every dimension again.
// EZD-2114 (AC-EZD-2114-1, -3): a duct run picks by its drawn outline (ductRunPickShape), so the register or equipment
// at its end, being smaller, picks first; a hidden or locked Mechanical layer keeps it out, as for an hvac object.
// EZD-3039 (AC-EZD-3039-4): a hosted cabinet (a run member with its own geometry) picks by its plan footprint
// (geometry cabinetPlanFootprint); like an opening on its host wall it is re-placed when its host wall or run changes.
import {
  cabinetPlanFootprint,
  cabinetPlanPickShape,
  isCabinetRunMember,
  type CabinetRunMember,
  dimensionLine,
  measureDimension,
  roomInsideBox,
  textBlock,
  wallsOuterBox,
  DIMENSION_PAPER_SIZE,
  PAPER_SIZE_IN,
  type AnnotationScale,
  type DimensionObject,
  type TextObject,
  type RevisionCloudObject,
  blockingPickShape,
  type BlockingObject,
  type BeamData,
  type SwitchZoneData,
  type ActGridData,
  createSpatialIndex,
  engineerMark,
  engineerMarkCenter,
  engineerRequired,
  fixturePickShape,
  ductRunPickShape,
  openingPickShape,
  roomPickShape,
  parseStoredObject,
  shapeBounds,
  shapeDistance,
  shapeInRect,
  shapeTouchesRect,
  tileShowerPickShape,
  poolPickShape,
  stairPickShape,
  guardPickShape,
  rampPickShape,
  loftPickShape,
  utilityPointPickShape,
  wallPickShape,
  type FixtureObject,
  type ModelObject,
  type OpeningObject,
  type PickShape,
  type Point,
  type Rect,
  type RoomObject,
  type SpatialIndex,
  type TileShowerObject,
  type UtilityPointObject,
  type WallObject,
  hasLevel,
} from '@ezdraft/geometry';
import { fireplacePickShape } from '@ezdraft/geometry/fireplaces';
import { objectShownBy, type PhaseFilter } from '../../lib/plan/phase-view';
import type { Objects } from '../model/patches';
import { pinPickRing, type PinObject } from '../plan/pins';

// EZD-220: a pin picks by the box around its head and stem.
function pinPickShape(o: PinObject): PickShape {
  const points = pinPickRing(o.data.geometry.point);
  const w = points[1].x - points[0].x;
  const h = points[2].y - points[1].y;
  return { kind: 'quad', points, area: w * h };
}

// EZD-215: the box around the note's triangle.
type NoteObject = Extract<ModelObject, { type: 'engineer_note' }>;
function notePickShape(o: NoteObject): PickShape | null {
  if (!engineerRequired(o.data)) return null;
  const [a, b, c] = engineerMark(engineerMarkCenter(o.data.geometry));
  const points: [Point, Point, Point, Point] = [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: c.y },
    { x: a.x, y: c.y },
  ];
  return { kind: 'quad', points, area: (b.x - a.x) * (c.y - a.y) };
}

// EZD-229: the objects that pick by their own shape, the existing details among them. A detail picks by the shape it
// shares: a soffit or chase by its polygon as a room, a detector at its point as a utility point, a register or attic
// hatch by its outline as a fixture (11 Budgets: one test and one shape-by-geometry fallthrough keep the editor's first
// download small).
type DetailObject = Extract<
  ModelObject,
  { type: 'hvac' | 'access' | 'device' | 'soffit' | 'chase' | 'ceiling_shape' | 'ceiling_tag' }
>;
// EZD-659 (AC-EZD-659-3): a pool or spa picks by its coping ring (poolPickShape).
type PoolObject = Extract<ModelObject, { type: 'pool' }>;
// EZD-645 (AC-EZD-645-3): a stair picks by its outline (stairPickShape).
type StairObject = Extract<ModelObject, { type: 'stair' }>;
// EZD-653 (AC-EZD-653-3): a fireplace picks by its masonry and hearth extension (fireplacePickShape).
type FireplaceObject = Extract<ModelObject, { type: 'fireplace' }>;
type LooseObject =
  | FixtureObject
  | UtilityPointObject
  | TileShowerObject
  | PoolObject
  | StairObject
  | Extract<ModelObject, { type: 'guard' | 'ramp' | 'loft' }> // EZD-647
  | Extract<ModelObject, { type: 'skylight' }> // EZD-649
  | FireplaceObject
  | Extract<ModelObject, { type: 'valve' }> // EZD-662: a valve picks as a utility point, by the 6" square holding its mark
  | PinObject
  | Extract<ModelObject, { type: 'duct_run' }> // EZD-2114
  | DetailObject
  | NoteObject
  | Extract<ModelObject, { type: 'room_line' }>; // EZD-3060
const isLoose = (o: ModelObject): o is LooseObject =>
  /^(fixture|utility_point|tile_shower|pool|stair|guard|ramp|loft|skylight|fireplace|valve|pin|duct_run|hvac|access|device|soffit|chase|engineer_note|ceiling_shape|ceiling_tag|room_line)$/.test(o.type);

/** EZD-511: the start mark's pick box half size, in model inches. */
export const ACT_START_PICK_IN = 6;

// EZD-2227 (CLAUDE.md rule 11): a beam set's and an ACT grid's start mark's pick shapes are worked out by a module
// loaded on first need (selection/ceiling-pick.ts), as EZD-3013's hosted devices are below, so the ceiling layout
// code stays out of the editor's first download. Until it loads, they pick by their room's outline (so a set the
// tool has just placed is selected); once it is in, they are placed again with their own shapes.
let ceilingPick: typeof import('./ceiling-pick') | null = null;
let ceilingLoad: Promise<void> | null = null;

/** EZD-2227: loads the beam set and ACT grid pick shapes, once; the index asks on first need (a test may first). */
export function loadCeilingPick(): Promise<void> {
  return (ceilingLoad ??= import('./ceiling-pick').then((m) => {
    ceilingPick = m;
  }));
}

export type PickIndex = {
  readonly floorId: string | null;
  // EZD-214 (Q-0671 (a)): an object the phase view hides is not in the index, so it is not clicked, boxed or taken
  // by Select all; a new filter version resyncs in full.
  sync(
    objects: Objects,
    floorId: string | null,
    changedIds: readonly string[],
    phase?: PhaseFilter | null,
  ): number;
  pick(p: Point, toleranceIn: number): string[];
  inRect(rect: Rect, mode: 'inside' | 'touch'): string[];
  all(): string[];
  has(id: string): boolean;
  body(id: string): readonly Point[] | null;
  // EZD-218: whether the id is an indexed room, and its boundary ring.
  isRoom(id: string): boolean;
  outline(id: string): readonly Point[] | null;
  lastQueryExamined(): number;
};

type Entry = { id: string; key: string; shape: PickShape; hosted: boolean; room: boolean };

function validRect(r: Rect): boolean {
  return (
    Number.isFinite(r.minX) &&
    Number.isFinite(r.minY) &&
    Number.isFinite(r.maxX) &&
    Number.isFinite(r.maxY) &&
    r.minX <= r.maxX &&
    r.minY <= r.maxY
  );
}

// D1 order: area ascending, then id lower-cased ascending.
const d1 = (a: Entry, b: Entry) =>
  a.shape.area - b.shape.area || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function parseOnFloor(
  id: string,
  objects: Objects,
  floorId: string | null,
  phase: PhaseFilter | null,
): ModelObject | null {
  const value = objects.get(id);
  if (value === undefined || floorId === null) return null;
  const r = parseStoredObject({
    id,
    type: value.type,
    schema_version: value.schemaVersion,
    data: value.data,
  });
  if (!r.ok || !hasLevel(r.object)) return null;
  // EZD-729: the kind puts a water or drain point in the Plumbing layer.
  const d = r.object.data as { status?: unknown; attributes?: { kind?: unknown } };
  // EZD-3036: and the id its model layer.
  if (!objectShownBy(phase, r.object.type, d.status, d.attributes?.kind, id)) return null;
  return r.object.data.level.toLowerCase() === floorId.toLowerCase() ? r.object : null;
}

// EZD-232: a revision cloud picks by its outline (a ring with area, as a switching zone), so the smaller objects it
// surrounds still pick first.
type AnnotationObject = DimensionObject | TextObject | RevisionCloudObject;

function annotationPickShape(
  o: AnnotationObject,
  scale: AnnotationScale,
  walls: ReadonlyMap<string, WallObject>,
  rooms: ReadonlyMap<string, RoomObject>,
): PickShape | null {
  const quad = (a: Point, b: Point, c: Point, d: Point, area: number): PickShape => ({
    kind: 'quad',
    points: [a, b, c, d],
    area,
  });
  if (o.type === 'revision_cloud') {
    const pts = o.data.geometry.boundary;
    let twice = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      const q = pts[(k + 1) % pts.length]!;
      twice += p.x * q.y - q.x * p.y;
    }
    return { kind: 'ring', points: pts, area: Math.abs(twice / 2) };
  }
  if (o.type === 'text') {
    const { box } = textBlock(o.data, scale);
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    return quad(
      { x: box.minX, y: box.minY },
      { x: box.maxX, y: box.minY },
      { x: box.maxX, y: box.maxY },
      { x: box.minX, y: box.maxY },
      w * h,
    );
  }
  const m = measureDimension(o.data, {
    wall: (id) => walls.get(id.toLowerCase()) ?? null,
    roomBox: (id) => {
      const r = rooms.get(id.toLowerCase());
      return r === undefined ? null : roomInsideBox(r);
    },
    floorBox: () => wallsOuterBox([...walls.values()]),
  });
  if (m === null) return null;
  const em = PAPER_SIZE_IN[DIMENSION_PAPER_SIZE] * scale.paperPtPerIn * scale.modelInPerPt;
  if (m.kind === 'angular') {
    const r = m.radius + 2 * em;
    const { x, y } = m.vertex;
    const minX = x - r;
    const minY = y - r;
    return quad(
      { x: minX, y: minY },
      { x: x + r, y: minY },
      { x: x + r, y: y + r },
      { x: minX, y: y + r },
      4 * r * r,
    );
  }
  const ends = dimensionLine(m, o.data.attributes.offset);
  const n = m.normal;
  const at = (p: Point, k: number): Point => ({ x: p.x + n.x * k, y: p.y + n.y * k });
  return quad(
    at(ends.from, -em),
    at(ends.to, -em),
    at(ends.to, em),
    at(ends.from, em),
    m.length * 2 * em,
  );
}

// EZD-216: `annotation`, when given, is the plan's text size now (the plan scale); a sheet's otherwise.
// EZD-3013: a wall or run-side device picks at its plan point, worked out from its host by a module loaded on first
// need (electrical/hosted-device-pick.ts), so the editor's first download keeps within its budget (CLAUDE.md rule 11;
// e2e EZD-2080). Until it loads, a hosted device picks at its stored point if it has one.
// EZD-3085 (ticket "Selecting or dragging a moved symbol on the working plan acts on the device at its true
// location"): a wall device the plan draws moved off a stacked spot picks where it is drawn, worked out with the other
// indexed (shown) devices of its wall; so a click on the moved symbol selects that device, and a drag moves it from
// its stored offset by the pointer's travel. Its siblings are placed again when one of them changes.
let hostedPick: typeof import('../electrical/hosted-device-pick').hostedDevicePickPoint | null = null;
let hostedLoad: Promise<unknown> | null = null;

export function createPickIndex(opts: { annotation?: () => AnnotationScale } = {}): PickIndex {
  const annotation = opts.annotation ?? (() => ({ paperPtPerIn: 72, modelInPerPt: 12 / 18 }));
  let annotations = new Map<string, AnnotationObject>();
  let spatial: SpatialIndex = createSpatialIndex();
  let floor: string | null = null;
  let version: number | null = null;
  // Keyed by lower-cased id.
  let entries = new Map<string, Entry>();
  let walls = new Map<string, WallObject>();
  let openings = new Map<string, OpeningObject | BlockingObject>();
  let loose = new Map<string, LooseObject>();
  let rooms = new Map<string, RoomObject>();
  // EZD-510: the room-held objects, beam sets and switching zones, in one map.
  let beams = new Map<
    string,
    | { id: string; type: 'beam'; data: BeamData }
    | { id: string; type: 'switch_zone'; data: SwitchZoneData }
    | { id: string; type: 'act_grid'; data: ActGridData }
  >();
  // EZD-3039: hosted cabinets, by lower-cased id.
  let cabinets = new Map<string, CabinetRunMember>();
  let hostOf = new Map<string, string | null>();
  let byHost = new Map<string, Set<string>>();
  // EZD-3013: the last synced objects, read for a run-side device's run and its cabinets.
  let lastObjects: Objects = new Map();
  let lastPhase: PhaseFilter | null = null;
  let waiting = false;
  let ceilingWaiting = false;

  const dropOpening = (key: string) => {
    const old = hostOf.get(key);
    if (old !== undefined && old !== null) {
      const set = byHost.get(old);
      set?.delete(key);
      if (set !== undefined && set.size === 0) byHost.delete(old);
    }
    hostOf.delete(key);
    openings.delete(key);
    beams.delete(key);
  };

  const hostBy = (key: string, host: string | null) => {
    hostOf.set(key, host);
    if (host === null) return;
    let set = byHost.get(host);
    if (set === undefined) {
      set = new Set<string>();
      byHost.set(host, set);
    }
    set.add(key);
  };

  // Records the parsed object under its lower-cased key (the types that pick); anything else is dropped.
  const record = (key: string, object: ModelObject | null) => {
    walls.delete(key);
    loose.delete(key);
    annotations.delete(key);
    rooms.delete(key);
    cabinets.delete(key);
    dropOpening(key);
    if (
      object !== null &&
      (object.type === 'dimension' || object.type === 'text' || object.type === 'revision_cloud')
    ) {
      annotations.set(key, object as AnnotationObject);
    } else if (object !== null && object.type === 'room') {
      rooms.set(key, object);
    } else if (object !== null && isLoose(object)) {
      loose.set(key, object);
      // EZD-3013: a wall or run-side device is placed from its host, so it is re-placed when its host changes.
      if (object.type === 'device') {
        const h = object.data.geometry.host;
        if (h !== undefined && 'offset' in h) hostBy(key, (h.kind === 'wall' ? h.wallId : h.runId).toLowerCase());
      }
    } else if (object !== null && isCabinetRunMember(object) && object.data.geometry !== undefined) {
      cabinets.set(key, object);
      const h = object.data.geometry.host;
      hostBy(key, (h.kind === 'wall' ? h.wallId : h.runId).toLowerCase());
    } else if (object !== null && object.type === 'wall') {
      walls.set(key, object);
    } else if (object !== null && (object.type === 'opening' || object.type === 'blocking')) {
      openings.set(key, object);
      hostBy(key, object.data.geometry.hostWallId?.toLowerCase() ?? null);
    } else if (
      object !== null &&
      (object.type === 'beam' || object.type === 'switch_zone' || object.type === 'act_grid')
    ) {
      beams.set(key, object);
      hostBy(key, object.data.geometry.roomId.toLowerCase());
    }
  };

  // EZD-3039: what a cabinet's footprint reads: its host wall or run, read from the last synced objects whatever their
  // layer, so a cabinet still picks while the Walls layer is off.
  // EZD-3085: the indexed devices hosted on the same wall as the key's device (the device itself included).
  const wallSiblingKeys = (key: string): string[] => {
    const host = hostOf.get(key);
    if (host === undefined || host === null) return [];
    return [...(byHost.get(host) ?? [])].filter((k) => {
      const o = loose.get(k);
      return o?.type === 'device' && o.data.geometry.host?.kind === 'wall';
    });
  };
  const wallSiblings = (key: string) =>
    wallSiblingKeys(key).map((k) => loose.get(k) as Extract<LooseObject, { type: 'device' }>);

  const cabinetHostObjects = (cabinet: CabinetRunMember): ModelObject[] => {
    const h = cabinet.data.geometry?.host;
    if (h === undefined) return [];
    const want = (h.kind === 'wall' ? h.wallId : h.runId).toLowerCase();
    for (const [id, v] of lastObjects) {
      if (id.toLowerCase() !== want) continue;
      const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
      return r.ok ? [r.object] : [];
    }
    return [];
  };

  const shapeOf = (
    key: string,
  ): { id: string; shape: PickShape; hosted: boolean; room?: boolean } | null => {
    const note = annotations.get(key);
    if (note !== undefined) {
      const shape = annotationPickShape(note, annotation(), walls, rooms);
      return shape === null ? null : { id: note.id, shape, hosted: false };
    }
    const room = rooms.get(key);
    if (room !== undefined) {
      const shape = roomPickShape(room);
      return shape === null ? null : { id: room.id, shape, hosted: false, room: true };
    }
    const cabinet = cabinets.get(key);
    if (cabinet !== undefined) {
      const footprint = cabinetPlanFootprint(cabinet, cabinetHostObjects(cabinet));
      return footprint === null ? null : { id: cabinet.id, shape: cabinetPlanPickShape(footprint), hosted: false };
    }
    const wall = walls.get(key);
    if (wall !== undefined) {
      const shape = wallPickShape(wall);
      return shape === null ? null : { id: wall.id, shape, hosted: false };
    }
    const free = loose.get(key);
    if (free?.type === 'device' && 'offset' in (free.data.geometry.host ?? {})) {
      // EZD-3013: a wall or run-side device picks by the utility mark's square at its plan point, worked out from its
      // host; one with none does not pick. Any other device picks at its point below.
      let at = free.data.geometry.point ?? null;
      if (hostedPick !== null)
        at = hostedPick(
          free,
          walls,
          () => [...lastObjects.keys()].flatMap((id) => parseOnFloor(id, lastObjects, floor, lastPhase) ?? []),
          wallSiblings(key),
        );
      else if (!waiting) {
        waiting = true;
        void (hostedLoad ??= import('../electrical/hosted-device-pick').then((m) => {
          hostedPick = m.hostedDevicePickPoint;
        })).then(() => {
          for (const k of loose.keys()) place(k);
        });
      }
      const shape = at === null ? null : utilityPointPickShape({ data: { geometry: { point: at } } } as never);
      return shape === null ? null : { id: free.id, shape, hosted: false };
    }
    if (free !== undefined) {
      // A fixture, register, hatch or skylight (EZD-649) has neither a boundary nor a point; a utility point or detector has a point.
      const g = free.data.geometry as { boundary?: unknown; point?: unknown };
      const shape =
        free.type === 'engineer_note'
          ? notePickShape(free)
          : free.type === 'tile_shower'
          ? tileShowerPickShape(free)
          : free.type === 'pool'
          ? poolPickShape(free)
          : free.type === 'stair'
          ? stairPickShape(free)
          : free.type === 'guard' // EZD-647: a guard by its line, a ramp and a loft by their outlines
          ? guardPickShape(free)
          : free.type === 'ramp'
          ? rampPickShape(free)
          : free.type === 'loft'
          ? loftPickShape(free)
          : free.type === 'fireplace'
          ? fireplacePickShape(free)
          : free.type === 'duct_run'
          ? ductRunPickShape(free)
          : free.type === 'room_line' // EZD-3060: a room line by its line, as a wall's bar
          ? ({ kind: 'bar', from: free.data.geometry.start, to: free.data.geometry.end, area: 0 } as const)
          : free.type === 'pin'
            ? pinPickShape(free)
            : g.boundary
              ? roomPickShape(free as unknown as RoomObject)
              : g.point
                ? utilityPointPickShape(free as UtilityPointObject)
                : fixturePickShape(free as FixtureObject);
      return shape === null ? null : { id: free.id, shape, hosted: false };
    }
    const beam = beams.get(key);
    if (beam !== undefined) {
      const room = rooms.get(beam.data.geometry.roomId.toLowerCase());
      const pick = ceilingPick;
      if (pick === null && beam.type !== 'switch_zone' && !ceilingWaiting) {
        // EZD-2227: the beam set or ACT grid picks once its module is in.
        ceilingWaiting = true;
        void loadCeilingPick().then(() => {
          for (const k of beams.keys()) place(k);
        });
      }
      // EZD-510: a zone's outline picks as a room's does (a ring with area).
      const shape =
        room === undefined
          ? null
          : beam.type === 'switch_zone'
            ? roomPickShape(beam as unknown as RoomObject)
            : pick === null
              ? // EZD-2227: until the module is in, by its room's outline, so a set just placed is selected.
                roomPickShape(room)
              : beam.type === 'beam'
                ? pick.beamSetPickShape(beam.data, room.data)
                : pick.actStartPickShape(beam.data, room.data, ACT_START_PICK_IN);
      return shape === null ? null : { id: beam.id, shape, hosted: false };
    }
    const opening = openings.get(key);
    if (opening === undefined) return null;
    const hostId = opening.data.geometry.hostWallId;
    const host = hostId === null ? null : (walls.get(hostId.toLowerCase()) ?? null);
    const shape =
      opening.type === 'blocking'
        ? blockingPickShape(opening, host)
        : openingPickShape(opening, host);
    return shape === null ? null : { id: opening.id, shape, hosted: hostId !== null };
  };

  // Upserts or removes the key's entry; true when the index was written.
  const place = (key: string): boolean => {
    const next = shapeOf(key);
    const old = entries.get(key);
    if (next === null) {
      if (old === undefined) return false;
      spatial.remove(old.id);
      entries.delete(key);
      return true;
    }
    if (old !== undefined && old.id !== next.id) spatial.remove(old.id);
    spatial.upsert(next.id, shapeBounds(next.shape));
    entries.set(key, {
      id: next.id,
      key,
      shape: next.shape,
      hosted: next.hosted,
      room: next.room === true,
    });
    return true;
  };

  const sorted = (list: Entry[]) => list.sort(d1).map((e) => e.id);

  const entriesOf = (ids: readonly string[]): Entry[] => {
    const out: Entry[] = [];
    for (const id of ids) {
      const e = entries.get(id.toLowerCase());
      if (e !== undefined) out.push(e);
    }
    return out;
  };

  return {
    get floorId() {
      return floor;
    },
    sync(objects, floorId, changedIds, phase = null) {
      lastObjects = objects;
      lastPhase = phase;
      const v = phase === null ? null : phase.version();
      if (floorId !== floor || v !== version) {
        spatial = createSpatialIndex();
        floor = floorId;
        version = v;
        entries = new Map();
        walls = new Map();
        openings = new Map();
        loose = new Map();
        rooms = new Map();
        beams = new Map();
        annotations = new Map();
        cabinets = new Map();
        hostOf = new Map();
        byHost = new Map();
        for (const id of objects.keys())
          record(id.toLowerCase(), parseOnFloor(id, objects, floorId, phase));
        let count = 0;
        for (const key of [
          ...walls.keys(),
          ...openings.keys(),
          ...loose.keys(),
          ...rooms.keys(),
          ...beams.keys(),
          ...annotations.keys(),
          ...cabinets.keys(),
        ])
          if (place(key)) count += 1;
        return count;
      }
      // EZD-216: a wall or room changed (or gone) places every dimension again, as each may measure it.
      const measured = changedIds.some((id) => {
        const k = id.toLowerCase();
        return walls.has(k) || rooms.has(k) || objects.get(id)?.type === 'wall' || objects.get(id)?.type === 'room';
      });
      const affected = new Set<string>();
      for (const id of changedIds) {
        const key = id.toLowerCase();
        affected.add(key);
        for (const o of byHost.get(key) ?? []) affected.add(o);
      }
      // EZD-3085: a wall device's siblings on its wall, before and after the change, as their stacking may change.
      for (const id of changedIds) for (const k of wallSiblingKeys(id.toLowerCase())) affected.add(k);
      for (const id of changedIds)
        record(id.toLowerCase(), parseOnFloor(id, objects, floorId, phase));
      for (const id of changedIds)
        for (const o of byHost.get(id.toLowerCase()) ?? []) affected.add(o);
      for (const id of changedIds) for (const k of wallSiblingKeys(id.toLowerCase())) affected.add(k);
      const gone = changedIds.some((id) => !objects.has(id));
      if (measured || gone)
        for (const [k, o] of annotations) if (o.type === 'dimension') affected.add(k);
      let count = 0;
      for (const key of affected) if (place(key)) count += 1;
      return count;
    },
    pick(p, toleranceIn) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return [];
      if (!Number.isFinite(toleranceIn) || !(toleranceIn > 0)) return [];
      const t = toleranceIn;
      const found = entriesOf(
        spatial.query({ minX: p.x - t, minY: p.y - t, maxX: p.x + t, maxY: p.y + t }),
      );
      const scored = found.filter((e) => !e.room).map((e) => ({ e, d: shapeDistance(e.shape, p) }));
      const under = scored.filter((s) => s.d === 0);
      const hits = under.length > 0 ? under : scored.filter((s) => s.d <= t);
      const holding = found.filter((e) => e.room && shapeDistance(e.shape, p) === 0);
      return [...sorted(hits.map((s) => s.e)), ...sorted(holding)];
    },
    inRect(rect, mode) {
      if (!validRect(rect)) return [];
      const test = mode === 'inside' ? shapeInRect : shapeTouchesRect;
      return sorted(entriesOf(spatial.query(rect)).filter((e) => test(e.shape, rect)));
    },
    all() {
      return sorted([...entries.values()]);
    },
    has(id) {
      return entries.has(id.toLowerCase());
    },
    body(id) {
      const e = entries.get(id.toLowerCase());
      if (e === undefined || !e.hosted || e.shape.kind !== 'quad') return null;
      return e.shape.points;
    },
    isRoom(id) {
      return entries.get(id.toLowerCase())?.room === true;
    },
    outline(id) {
      const e = entries.get(id.toLowerCase());
      if (e === undefined || !e.room || e.shape.kind !== 'ring') return null;
      return e.shape.points;
    },
    lastQueryExamined() {
      return spatial.lastQueryExamined();
    },
  };
}
