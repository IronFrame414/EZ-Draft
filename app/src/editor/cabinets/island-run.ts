// EZD-3058 (2.5D build spec "Input and editing > Placement behavior": "Base cabinets clicked in open floor start or
// join an island run"; "Model data > Island or peninsula run"; AC-EZD-3058-1 to -4; vault/build/assumptions/EZD-3058.md):
// what a Cabinet tool click off every wall does with a base cabinet. Split out of cabinet-tool.ts so the island-run
// math is its own module (it loads with the drawing engine, never with the editor's first load). Pure: no React, no DOM.
import { CURRENT_SCHEMA_VERSION, type ModelObject, type Point } from '@ezdraft/geometry';
import { wallInsideSide } from '@ezdraft/geometry/walls';
import {
  COMPARISON_TOLERANCE_IN,
  effectiveCabinetRunKind,
  wallFaceLines,
  type WallObject,
} from '@ezdraft/geometry';
import {
  ISLAND_BASE_HEIGHT_DEFAULT,
  isCabinetRunMember,
  settleIslandRun,
  type CabinetRun,
  type CabinetRunMember,
} from '@ezdraft/geometry/cabinets';
import type { Change } from '../model/patches';
import { idKey, sameId } from '../shared/ids';
import type { CabinetToolClick, CabinetToolInput } from './cabinet-tool';

const tol = COMPARISON_TOLERANCE_IN;

// EZD-3058: the spec's placement snap ("Geometry and height rules > Cabinet placement on a wall"), used as the reach
// of a run's end.
export const ISLAND_JOIN_SNAP_IN = 8;

type P = { x: number; y: number };
const add = (p: P, v: P, k: number): P => ({ x: p.x + v.x * k, y: p.y + v.y * k });

function segmentDistance(p: P, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 <= 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Open floor: the click is farther than `depth` from every wall's inside face (the face segment, either side). */
export function isOpenFloor(walls: readonly WallObject[], at: Point, depth: number): boolean {
  for (const wall of walls) {
    const face = wallFaceLines(wall.data)[wallInsideSide(wall)];
    if (segmentDistance(at, face.start, face.end) <= depth + tol) return false;
  }
  return true;
}

/** A run's rotation: the degrees counter-clockwise from +x of its axis, 0 to under 360. */
export function cabinetRunRotation(run: CabinetRun): number {
  const { axis } = run.data.geometry;
  const deg = (Math.atan2(axis.y, axis.x) * 180) / Math.PI;
  const r = ((deg % 360) + 360) % 360;
  return Math.abs(r - 360) <= 1e-9 || Math.abs(r) <= 1e-9 ? 0 : r;
}

type IslandEnd = { run: CabinetRun; end: 'start' | 'end'; distance: number; length: number };

/** The members hosted on `run` (its base row and those in no row; its upper row is left out). */
function runBaseMembers(run: CabinetRun, objects: readonly ModelObject[]): CabinetRunMember[] {
  const upper = new Set(run.data.attributes.upper.map(idKey));
  return runMembers(run, objects).filter((o) => !upper.has(idKey(o.id)));
}

/** Every member hosted on `run`, both rows. */
function runMembers(run: CabinetRun, objects: readonly ModelObject[]): CabinetRunMember[] {
  const key = idKey(run.id);
  return objects.filter(
    (o): o is CabinetRunMember =>
      isCabinetRunMember(o) &&
      o.data.geometry?.host.kind === 'run' &&
      idKey(o.data.geometry.host.runId) === key,
  );
}

/** The nearest end of an island run on `level` within the 8" snap of `at`, or null. */
export function islandRunEndAt(
  objects: readonly ModelObject[],
  at: Point,
  level: string,
  depth: number,
): IslandEnd | null {
  let best: IslandEnd | null = null;
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    const run = o as CabinetRun;
    if (!sameId(run.data.level, level)) continue;
    if (
      effectiveCabinetRunKind(run.data.attributes.kind, run.data.geometry.hostWallId) !== 'island'
    )
      continue;
    const { start, axis } = run.data.geometry;
    const len = Math.hypot(axis.x, axis.y);
    if (len <= tol) continue;
    const u = { x: axis.x / len, y: axis.y / len };
    const f = { x: -u.y, y: u.x };
    const members = runBaseMembers(run, objects);
    let length = 0;
    let runDepth = 0;
    for (const m of members) {
      length = Math.max(length, m.data.geometry!.offset + m.data.attributes.width);
      runDepth = Math.max(runDepth, m.data.attributes.depth);
    }
    if (runDepth === 0) runDepth = depth;
    for (const [end, along] of [
      ['start', 0],
      ['end', length],
    ] as const) {
      const back = add(start, u, along);
      const distance = segmentDistance(at, back, add(back, f, runDepth));
      if (distance > ISLAND_JOIN_SNAP_IN + tol) continue;
      if (best !== null && distance >= best.distance) continue;
      best = { run, end, distance, length };
    }
  }
  return best;
}

const valueOf = (o: ModelObject): Change['value'] => ({
  type: o.type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: o.data,
});

export function islandClick(
  input: CabinetToolInput,
  walls: readonly WallObject[],
): CabinetToolClick {
  return settled(islandClickRaw(input, walls), input.objects);
}

// EZD-3059 (ticket spec_ref: "when an island run is placed ... so that one end is within 8 inches of a wall's inside
// face, that end snaps flush to the face, the run turns square to the wall, and attachedWallId is set"): the started
// or joined run settles against the walls (cabinets/peninsula.ts settleIslandRun), in the same change set.
function settled(r: CabinetToolClick, objects: readonly ModelObject[]): CabinetToolClick {
  if (r.kind !== 'island') return r;
  const made = new Map(
    r.changes.flatMap((c) =>
      c.value === null
        ? []
        : [[idKey(c.id), { id: c.id, type: c.value.type, data: c.value.data } as ModelObject]],
    ),
  );
  const after = [
    ...objects.map((o) => made.get(idKey(o.id)) ?? o),
    ...[...made.values()].filter((o) => !objects.some((x) => sameId(x.id, o.id))),
  ];
  const run = after.find((o): o is CabinetRun => o.type === 'cabinet_run' && sameId(o.id, r.runId));
  if (run === undefined) return r;
  const moved = settleIslandRun(run, after);
  if (moved.length === 0) return r;
  const swap = new Map(moved.map((o) => [idKey(o.id), o]));
  const changes = r.changes.map((c) => {
    const o = swap.get(idKey(c.id));
    if (o === undefined) return c;
    swap.delete(idKey(c.id));
    return { id: c.id, value: valueOf(o) };
  });
  return {
    ...r,
    changes: [...changes, ...[...swap.values()].map((o) => ({ id: o.id, value: valueOf(o) }))],
  };
}

function islandClickRaw(input: CabinetToolInput, walls: readonly WallObject[]): CabinetToolClick {
  const { objects, at, choice } = input;
  const a = choice.attributes;
  const boxId = input.newId();
  const box = (runId: string, offset: number, position: Point, rotation: number): Change => ({
    id: boxId,
    value: {
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { host: { kind: 'run', runId }, offset, position, rotation },
        status: input.status,
        level: input.level,
        attributes: { ...a, group: 'base' },
      },
    },
  });

  const near = islandRunEndAt(objects, at, input.level, a.depth);
  if (near !== null) {
    const { run, end, length } = near;
    const { start, axis } = run.data.geometry;
    const len = Math.hypot(axis.x, axis.y);
    const u = { x: axis.x / len, y: axis.y / len };
    const f = { x: -u.y, y: u.x };
    const rotation = cabinetRunRotation(run);
    const w = a.width;
    const attrs = run.data.attributes;
    if (end === 'end') {
      const position = add(add(start, u, length + w / 2), f, a.depth / 2);
      const nextRun = {
        ...run,
        data: { ...run.data, attributes: { ...attrs, base: [...attrs.base, boxId] } },
      };
      return {
        kind: 'island',
        joined: true,
        runId: run.id,
        changes: [box(run.id, length, position, rotation), { id: run.id, value: valueOf(nextRun) }],
      };
    }
    // At the run's start: the run's start moves back by the new width and every member's offset grows by it, so
    // offsets stay 0 or more and the members keep their places.
    const newStart = add(start, u, -w);
    const position = add(add(newStart, u, w / 2), f, a.depth / 2);
    // Both rows shift, so an upper member keeps its place too.
    const shifted: Change[] = runMembers(run, objects).map((m) => ({
      id: m.id,
      value: valueOf({
        ...m,
        data: { ...m.data, geometry: { ...m.data.geometry!, offset: m.data.geometry!.offset + w } },
      } as ModelObject),
    }));
    const nextRun = {
      ...run,
      data: {
        ...run.data,
        geometry: { ...run.data.geometry, start: newStart },
        attributes: { ...attrs, base: [boxId, ...attrs.base] },
      },
    };
    return {
      kind: 'island',
      joined: true,
      runId: run.id,
      changes: [
        box(run.id, 0, position, rotation),
        ...shifted,
        { id: run.id, value: valueOf(nextRun) },
      ],
    };
  }

  if (!isOpenFloor(walls, at, a.depth)) return { kind: 'not_near' };
  // A new island run at rotation 0 (axis +x, front toward +y, as the sample kitchen's island), the box centred on
  // the click; the run's start is the box's back corner at its start end. The box goes first, as the sample's.
  const runId = input.newId();
  const runStart = { x: at.x - a.width / 2, y: at.y - a.depth / 2 };
  const run: Change = {
    id: runId,
    value: {
      type: 'cabinet_run',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { hostWallId: null, start: runStart, axis: { x: 1, y: 0 } },
        level: input.level,
        attributes: {
          name: ISLAND_RUN_NAME,
          base: [boxId],
          upper: [],
          kind: 'island',
          baseHeight: input.islandBaseHeight ?? ISLAND_BASE_HEIGHT_DEFAULT,
        },
      },
    },
  };
  return {
    kind: 'island',
    joined: false,
    runId,
    changes: [box(runId, 0, { x: at.x, y: at.y }, 0), run],
  };
}

// The stored name of a new island run, as the sample kitchen's (vault/build/assumptions/EZD-3058.md).
export const ISLAND_RUN_NAME = 'Island';
