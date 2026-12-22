// Move tool reducer, drag session, outcomes and preview (EZD-212b; vault/plans/EZD-212b.md D2-D5b; S03 Move; Q-0630
// rows 11, 35; Q-0570; Q-0633 G12). Pure: no React, no DOM.
// EZD-227 Build (AC-EZD-227-1): a lone blocking drags along its wall as a lone opening does (slideBlocking).
// EZD-505 (S05 Controls "Canvas drag on object: Moves the object; live dimensions show. Beams in a set move as a
// set"): a selected beam set moves whole (moveBeamSet); the other selected objects move as before.
// EZD-743 (AC-EZD-743-2): selected equipment and registers (hvac) move by the delta, and so do selected duct runs
// (every corner); model-changes.ts makes the ends of other runs follow a moved hvac object.
// EZD-2114 (AC-EZD-2114-2): a moved run's end tied to an hvac object that is not moved with it stays on that object.
import {
  beamSetPickShape,
  moveBeamSet,
  blockingHostUpdates,
  blockingPickShape,
  slideBlocking,
  type BlockingObject,
  moveSelection,
  openingHostUpdates,
  fixturePickShape,
  openingPickShape,
  tileShowerPickShape,
  poolPickShape,
  stairPickShape,
  guardPickShape,
  ductRunPickShape,
  rampPickShape,
  loftPickShape,
  utilityPointPickShape,
  pointsEqual,
  slideOpening,
  typedMoveDelta,
  wallPickShape,
  type ModelObject,
  type MoveSelectionResult,
  type OpeningObject,
  type PickShape,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { fireplacePickShape } from '@ezdraft/geometry/fireplaces';
import type { MessageKey } from '../../server/messages/catalog';
import { idKey } from '../shared/ids';

// D3: equal to the selection controller's SAME_SPOT_PX (not imported: that would close an import cycle).
export const MOVE_DRAG_PX = 10;

type Refusal = Extract<MoveSelectionResult, { ok: false }>['reason'];

export const MOVE_REFUSALS: Readonly<Record<Refusal, MessageKey>> = {
  zero_length: 'office.tools.gap.zero_length',
  too_long: 'office.tools.gap.too_long',
  join_lost: 'office.tools.gap.join_lost',
  not_found: 'office.tools.move.failed',
  invalid_delta: 'office.tools.move.failed',
};

export type MoveToolState = {
  readonly base: Point | null;
  readonly ids: readonly string[];
  readonly held: 'none' | 'select' | 'base' | 'target';
  readonly at: Point | null;
};

export type MoveInput =
  | { type: 'press'; at: Point; selected: readonly string[]; picked: readonly string[] }
  | { type: 'move'; at: Point }
  | { type: 'release'; at: Point; dragged: boolean }
  | { type: 'typed'; distance: number | null }
  | { type: 'escape' }
  | { type: 'cancel' };

export type MoveCommit = { ids: readonly string[]; delta: Point; drag: boolean };

export type MoveStep = {
  state: MoveToolState;
  select: readonly string[] | null;
  commit: MoveCommit | null;
  message: MessageKey | null;
  exit: boolean;
};

export type MoveDrag = {
  ids: readonly string[];
  base: Point;
  original: OpeningObject | null;
  slide: OpeningObject | null;
  blockOriginal?: BlockingObject | null;
  blockSlide?: BlockingObject | null;
};

export type MoveOutcome = { ok: true; changed: ModelObject[] } | { ok: false; message: MessageKey };

export function initialMoveToolState(): MoveToolState {
  return { base: null, ids: [], held: 'none', at: null };
}

const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

const reset = (at: Point | null): MoveToolState => ({ ...initialMoveToolState(), at });

const step = (state: MoveToolState, more: Partial<Omit<MoveStep, 'state'>> = {}): MoveStep => ({
  state,
  select: null,
  commit: null,
  message: null,
  exit: false,
  ...more,
});

export function reduceMoveTool(state: MoveToolState, input: MoveInput): MoveStep {
  switch (input.type) {
    case 'press': {
      if (state.held !== 'none') return step(state);
      const at = input.at;
      if (state.base === null) {
        if (input.selected.length === 0) {
          const first = input.picked[0];
          if (first === undefined) return step({ ...state, at });
          return step({ base: at, ids: [first], held: 'select', at }, { select: [first] });
        }
        return step({ base: at, ids: input.selected, held: 'base', at });
      }
      return step({ ...state, held: 'target', at });
    }
    case 'move':
      return step({ ...state, at: input.at });
    case 'release': {
      const at = input.at;
      if (state.held === 'none' || state.base === null) return step({ ...state, at });
      const delta = minus(at, state.base);
      if (state.held === 'target')
        return step(reset(at), { commit: { ids: state.ids, delta, drag: false } });
      if (input.dragged) return step(reset(at), { commit: { ids: state.ids, delta, drag: true } });
      if (state.held === 'select') return step(reset(at));
      return step({ ...state, held: 'none', at });
    }
    case 'typed': {
      if (input.distance === null) return step(state);
      if (state.base === null) return step(state, { message: 'office.tools.move.click_base' });
      const d = typedMoveDelta(input.distance, minus(state.at ?? state.base, state.base));
      if (d === null) return step(state, { message: 'office.tools.move.no_direction' });
      return step(reset(state.at), { commit: { ids: state.ids, delta: d, drag: false } });
    }
    case 'escape':
      if (state.base === null && state.held === 'none') return step(state, { exit: true });
      return step(reset(state.at));
    case 'cancel':
      if (state.held !== 'none') return step(reset(state.at));
      return step(state);
  }
}

const isWall = (o: ModelObject): o is WallObject => o.type === 'wall';

const levelWalls = (objects: readonly ModelObject[], level: string): WallObject[] =>
  objects.filter((o): o is WallObject => isWall(o) && idKey(o.data.level) === idKey(level));

export function startMoveDrag(
  objects: readonly ModelObject[],
  ids: readonly string[],
  base: Point,
): MoveDrag {
  let lone: OpeningObject | null = null;
  let block: BlockingObject | null = null;
  if (ids.length === 1) {
    const id = idKey(ids[0]!);
    const o = objects.find((x) => idKey(x.id) === id);
    if (o !== undefined && o.type === 'opening') lone = o;
    if (o !== undefined && o.type === 'blocking') block = o;
  }
  if (block !== null)
    return { ids, base, original: null, slide: null, blockOriginal: block, blockSlide: block };
  return { ids, base, original: lone, slide: lone };
}

export function dragTo(
  drag: MoveDrag,
  i: { objects: readonly ModelObject[]; level: string; at: Point; captureIn: number },
): MoveDrag {
  const { slide, original } = drag;
  const bo = drag.blockOriginal ?? null;
  if (bo !== null) {
    const delta = minus(i.at, drag.base);
    const blockSlide = slideBlocking({
      blocking: drag.blockSlide ?? bo,
      objects: i.objects,
      target: { x: bo.data.geometry.center.x + delta.x, y: bo.data.geometry.center.y + delta.y },
      captureIn: i.captureIn,
    });
    return { ...drag, blockSlide };
  }
  if (slide === null || original === null) return drag;
  const delta = minus(i.at, drag.base);
  const c = slideOpening({
    opening: slide,
    objects: i.objects,
    target: {
      x: original.data.geometry.center.x + delta.x,
      y: original.data.geometry.center.y + delta.y,
    },
    captureIn: i.captureIn,
  });
  const moved: OpeningObject = {
    ...slide,
    data: { ...slide.data, geometry: { ...slide.data.geometry, center: c } },
  };
  const walls = levelWalls(i.objects, i.level);
  const next =
    openingHostUpdates({ level: i.level, walls, previousWalls: walls, openings: [moved] })[0] ??
    moved;
  return { ...drag, slide: next };
}

type Mechanical = Extract<ModelObject, { type: 'hvac' | 'duct_run' }>;

// EZD-743: an hvac object or a duct run moved by `d`.
// EZD-2114 (AC-EZD-2114-2; vault/build/assumptions/EZD-2114.md): an end of a run tied to an hvac object moves only
// when that object moves in the same move (`moving`, lower-cased ids), so a tied end stays on its register or
// equipment; every other point moves by `d`.
function moveMechanical(o: Mechanical, d: Point, moving: ReadonlySet<string>): ModelObject {
  if (o.type === 'hvac') {
    const c = o.data.geometry.center;
    return {
      ...o,
      data: { ...o.data, geometry: { ...o.data.geometry, center: { x: c.x + d.x, y: c.y + d.y } } },
    };
  }
  const { startId, endId } = o.data.attributes;
  const held = (id: string | null) => id !== null && !moving.has(idKey(id));
  const pts = o.data.geometry.points;
  const last = pts.length - 1;
  return {
    ...o,
    data: {
      ...o.data,
      geometry: {
        points: pts.map((p, i) =>
          (i === 0 && held(startId)) || (i === last && held(endId))
            ? { x: p.x, y: p.y }
            : { x: p.x + d.x, y: p.y + d.y },
        ),
      },
    },
  };
}

export function clickOutcome(
  objects: readonly ModelObject[],
  ids: readonly string[],
  delta: Point,
): MoveOutcome {
  const wanted = new Set(ids.map(idKey));
  const beams = objects.filter(
    (o): o is Extract<ModelObject, { type: 'beam' }> =>
      o.type === 'beam' && wanted.has(idKey(o.id)),
  );
  const mechanical = objects.filter(
    (o): o is Mechanical => (o.type === 'hvac' || o.type === 'duct_run') && wanted.has(idKey(o.id)),
  );
  const ownIds = new Set([...beams, ...mechanical].map((b) => idKey(b.id)));
  const rest = ids.filter((id) => !ownIds.has(idKey(id)));
  if (ownIds.size > 0 && (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)))
    return { ok: false, message: MOVE_REFUSALS.invalid_delta };
  const r = moveSelection(objects, rest, delta);
  if (!r.ok) return { ok: false, message: MOVE_REFUSALS[r.reason] };
  if (ownIds.size === 0 || pointsEqual(delta, { x: 0, y: 0 }))
    return { ok: true, changed: r.changed };
  const moved = beams.map((b) => ({ ...b, data: moveBeamSet(b.data, delta) }));
  const movingHvac = new Set(mechanical.filter((o) => o.type === 'hvac').map((o) => idKey(o.id)));
  return {
    ok: true,
    changed: [
      ...r.changed,
      ...moved,
      ...mechanical.map((o) => moveMechanical(o, delta, movingHvac)),
    ],
  };
}

export function dragOutcome(
  drag: MoveDrag,
  i: { objects: readonly ModelObject[]; at: Point },
): MoveOutcome {
  const { slide, original } = drag;
  const bo = drag.blockOriginal ?? null;
  const bs = drag.blockSlide ?? null;
  if (bo !== null && bs !== null) {
    const a = bs.data.geometry;
    const b = bo.data.geometry;
    const same =
      pointsEqual(a.center, b.center) &&
      (a.hostWallId === null ? null : idKey(a.hostWallId)) ===
        (b.hostWallId === null ? null : idKey(b.hostWallId));
    return { ok: true, changed: same ? [] : [bs] };
  }
  if (slide !== null && original !== null) {
    const a = slide.data.geometry;
    const b = original.data.geometry;
    const sameHost =
      (a.hostWallId === null ? null : idKey(a.hostWallId)) ===
      (b.hostWallId === null ? null : idKey(b.hostWallId));
    return { ok: true, changed: pointsEqual(a.center, b.center) && sameHost ? [] : [slide] };
  }
  return clickOutcome(i.objects, drag.ids, minus(i.at, drag.base));
}

export function previewShapes(
  objects: readonly ModelObject[],
  level: string,
  changed: readonly ModelObject[],
): PickShape[] {
  const byId = new Map(changed.map((o) => [idKey(o.id), o]));
  const after = objects.map((o) => byId.get(idKey(o.id)) ?? o);
  const afterWalls = levelWalls(after, level);
  const previousWalls = levelWalls(objects, level);
  const out: PickShape[] = [];
  for (const o of changed) {
    let shape: PickShape | null = null;
    if (o.type === 'wall') shape = wallPickShape(o);
    else if (o.type === 'beam') {
      const roomId = idKey(o.data.geometry.roomId);
      const room = after.find(
        (x): x is Extract<ModelObject, { type: 'room' }> =>
          x.type === 'room' && idKey(x.id) === roomId,
      );
      shape = room === undefined ? null : beamSetPickShape(o.data, room.data);
    } else if (o.type === 'fixture' || o.type === 'skylight') shape = fixturePickShape(o); // EZD-649: or a skylight
    // EZD-662: a valve picks as a utility point, by the 6" square holding its mark.
    else if (o.type === 'utility_point' || o.type === 'valve')
      shape = utilityPointPickShape(o as Parameters<typeof utilityPointPickShape>[0]);
    else if (o.type === 'tile_shower') shape = tileShowerPickShape(o);
    // EZD-3013: a device by the utility mark's square at its plan point, worked out from its host after the move.
    else if (o.type === 'device') {
      const at = devicePlanPoint(o, after);
      shape =
        at === null
          ? null
          : utilityPointPickShape({ ...o, data: { ...o.data, geometry: { point: at } } } as unknown as Parameters<
              typeof utilityPointPickShape
            >[0]);
    }
    // EZD-659: a pool or spa by its coping ring.
    else if (o.type === 'pool') shape = poolPickShape(o);
    // EZD-645: a stair by its outline.
    else if (o.type === 'stair') shape = stairPickShape(o);
    // EZD-647: a guard by its line, a ramp and a loft by their outlines.
    else if (o.type === 'guard') shape = guardPickShape(o);
    else if (o.type === 'ramp') shape = rampPickShape(o);
    else if (o.type === 'loft') shape = loftPickShape(o);
    // EZD-653: a fireplace by its masonry and hearth extension.
    else if (o.type === 'fireplace') shape = fireplacePickShape(o);
    // EZD-2114: a duct run by its drawn outline (a corner drag or a move).
    else if (o.type === 'duct_run') shape = ductRunPickShape(o);
    else if (o.type === 'blocking') {
      const placed =
        blockingHostUpdates({ level, walls: afterWalls, previousWalls, blockings: [o] })[0] ?? o;
      const hostId = placed.data.geometry.hostWallId;
      const host =
        hostId === null ? null : (afterWalls.find((w) => idKey(w.id) === idKey(hostId)) ?? null);
      shape = blockingPickShape(placed, host);
    } else if (o.type === 'opening') {
      const placed =
        openingHostUpdates({ level, walls: afterWalls, previousWalls, openings: [o] })[0] ?? o;
      const hostId = placed.data.geometry.hostWallId;
      const host =
        hostId === null ? null : (afterWalls.find((w) => idKey(w.id) === idKey(hostId)) ?? null);
      shape = openingPickShape(placed, host);
    }
    if (shape !== null) out.push(shape);
  }
  return out;
}
