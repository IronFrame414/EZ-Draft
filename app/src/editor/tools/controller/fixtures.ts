// EZD-1919: the Fixtures tool (EZD-234; S03 Fixtures; Q-0704; AC-EZD-234-1, -2, -5): places the panel's choice at
// each click. Placing runs in `fixturesModule`, loaded when the tool is turned on or a fixture first moves; a click
// before it is there places nothing. After a move, the moved appliances' linked utility points that stayed are
// listed in `ui.utilities` (move.ts) until the next edit or Close.
// EZD-2044 (Q-0923; AC-EZD-2044-5): a shower head or handle is placed as blocking is, on the raw point against the
// walls, and a click off every wall says so.
// EZD-659 (Q-0789; AC-EZD-659-1, -2): with Pool or Spa or hot tub chosen, a press, drag and lift (or two clicks) place
// it on the rectangle between the snapped corners (pool-tool.ts), with the View's status, on the open floor.
// EZD-645 (Q-0789; AC-EZD-645-1): with Stair chosen, a click sets the bottom nosing and the next click the direction of
// travel (stair-tool.ts); the stair takes the View's status, on the open floor. Between the clicks the plan shows the
// line from the nosing to the pointer and the stair's outline.
// EZD-653 (Q-0789; AC-EZD-653-1): with a fireplace chosen, a click near a wall places it against that wall
// (controller/fireplace.ts).
import { isWallFixtureKind, stairPickShape, type PickShape, type StairObject } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { snapMarker, type FixtureChoice } from '../index';
import { fixturesModule } from '../fixtures-module';
import {
  initialPoolState,
  placePool,
  reducePool,
  type PoolInput,
  type PoolToolState,
} from '../pool-tool';
import {
  initialStairState,
  placeStair,
  reduceStair,
  STAIR_DEFAULTS,
  type StairInput,
  type StairToolState,
} from '../stair-tool';
import { onFireplacePointer } from './fireplace';
import { EMPTY_FRAME, NO_CONTEXT, captureIn, freeSnap, newStatus, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

// EZD-659: the state is the pool or spa being dragged, null otherwise.
// EZD-645: or the stair being placed (its bottom nosing set).
export type FixturesTool = { id: 'fixtures'; state: PoolToolState | StairToolState | null };

const poolState = (s: FixturesTool['state']): PoolToolState | null =>
  s !== null && 'corner' in s ? s : null;
const stairState = (s: FixturesTool['state']): StairToolState | null =>
  s !== null && 'from' in s ? s : null;

// EZD-645: a stair choice takes a click (a mouse press, or a touch lift) as its next point (stair-tool.ts).
function onStairPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const level = c.level;
  if (level === null || c.tool === null || c.tool.id !== 'fixtures') return;
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  c.lastContext = NO_CONTEXT;
  const at = result.point;
  const click = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
  const i: StairInput | null = click
    ? { type: 'click', at }
    : event.kind === 'move'
      ? { type: 'move', at }
      : event.kind === 'cancel'
        ? { type: 'cancel' }
        : null;
  if (i === null) return;
  const step = reduceStair(stairState(c.tool.state) ?? initialStairState(), i);
  c.tool = { id: 'fixtures', state: step.state };
  if (step.place !== null) {
    const change = placeStair(step.place[0], step.place[1], {
      level,
      newId: c.newId,
      status: newStatus(c),
    });
    if (change !== null) c.store.applyEdit([change]);
  }
  c.emitFrame();
}

// EZD-645: the outline of the stair the next click would place, from its bottom nosing toward the pointer.
function stairPreview(c: DrawingCore, s: StairToolState): PickShape[] {
  if (s.from === null || s.at === null || c.level === null) return [];
  const dx = s.at.x - s.from.x;
  const dy = s.at.y - s.from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [];
  const o: StairObject = {
    id: 'stair-preview',
    type: 'stair',
    data: {
      geometry: { point: s.from, axis: { x: dx / len, y: dy / len } },
      status: newStatus(c),
      level: c.level,
      attributes: STAIR_DEFAULTS,
    },
  };
  return [stairPickShape(o)];
}

// EZD-659: a pool or spa choice takes the pointer as a drag (pool-tool.ts).
function onPoolPointer(c: DrawingCore, event: PlanPointerEvent, kind: 'pool' | 'spa'): void {
  const level = c.level;
  if (level === null || c.tool === null || c.tool.id !== 'fixtures') return;
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  c.lastContext = NO_CONTEXT;
  const at = result.point;
  const i: PoolInput | null =
    event.kind === 'down' || event.kind === 'up'
      ? { type: event.kind, at, screen: event.screen }
      : event.kind === 'move'
        ? { type: 'move', at }
        : event.kind === 'cancel'
          ? { type: 'cancel' }
          : null;
  if (i === null) return;
  const step = reducePool(poolState(c.tool.state) ?? initialPoolState(), i);
  c.tool = { id: 'fixtures', state: step.state };
  if (step.place !== null) {
    const change = placePool(kind, step.place[0], step.place[1], {
      level,
      objects: c.models,
      newId: c.newId,
      status: newStatus(c),
    });
    if (change !== null) c.store.applyEdit([change]);
  }
  c.emitFrame();
}

// A mouse press, or a touch lift, places the panel's choice at the snapped point.
function onFixturePointer(c: DrawingCore, event: PlanPointerEvent): void {
  const level = c.level;
  if (level === null) return;
  const poolKind = c.ui.fixtureChoice?.type === 'pool' ? c.ui.fixtureChoice.kind : null;
  if (poolKind !== null) {
    onPoolPointer(c, event, poolKind);
    return;
  }
  if (c.ui.fixtureChoice?.type === 'stair') {
    onStairPointer(c, event);
    return;
  }
  if (c.ui.fixtureChoice?.type === 'fireplace') {
    onFireplacePointer(c, event, c.ui.fixtureChoice.construction);
    return;
  }
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  c.lastContext = NO_CONTEXT;
  const place = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
  const mod = fixturesModule.peek();
  const choice = c.ui.fixtureChoice;
  // EZD-233 (AC-EZD-233-2): a saved group places a copy centred on the snapped point, as one edit, and selects it.
  if (place && mod !== undefined && choice?.type === 'saved_group') {
    const { objects, numberHighs } = c.store.getState();
    const r = mod.placeSavedGroup(
      { objects, level, ids: [], newId: c.newId, highs: numberHighs },
      choice.payload,
      result.point,
    );
    if (!r.ok) c.deps.onMessage(r.messageKey);
    else if (r.changes.length > 0) {
      c.utilitiesSeq += 1;
      c.store.applyEdit(r.changes);
      c.setUi({ utilities: null });
    }
    c.emitFrame();
    return;
  }
  if (place && mod !== undefined && choice !== null) {
    // EZD-227: blocking takes the raw point, so the side of the wall it was clicked on is kept.
    const isBlocking = choice.type === 'blocking';
    const onWall = choice.type === 'fixture' && isWallFixtureKind(choice.kind);
    const change = mod.placeFixture(choice, isBlocking || onWall ? event.model : result.point, {
      level,
      objects: isBlocking || onWall ? c.walls : c.loose,
      newId: c.newId,
      captureIn: captureIn(c),
      status: newStatus(c),
    });
    if (change === null)
      c.deps.onMessage(
        isBlocking
          ? 'office.fixtures.blocking_invalid'
          : onWall
            ? 'office.fixtures.wall_fixture_invalid'
            : 'office.fixtures.invalid',
      );
    else {
      c.utilitiesSeq += 1;
      c.store.applyEdit([change]);
      c.setUi({ utilities: null });
    }
  }
  c.emitFrame();
}

export function setFixtureChoice(c: DrawingCore, choice: FixtureChoice): void {
  if (c.disposed) return;
  // EZD-743: a duct run choice turns on the Duct run tool with its kind and size.
  if (choice.type === 'duct') {
    c.ductSpec = { size: choice.size };
    c.selectTool('duct');
    return;
  }
  // EZD-659: a new choice drops a pool or spa half dragged. EZD-645: or a stair half placed.
  if (c.tool !== null && c.tool.id === 'fixtures') c.tool = { id: 'fixtures', state: null };
  c.setUi({ fixtureChoice: choice });
}

export function dismissUtilities(c: DrawingCore): void {
  if (c.disposed) return;
  c.utilitiesSeq += 1;
  c.setUi({ utilities: null });
}

// The panel's starting choice comes with the module.
function loadFixtures(c: DrawingCore): void {
  fixturesModule.load().then(
    (m) => {
      if (!c.disposed && c.ui.fixtureChoice === null)
        c.setUi({ fixtureChoice: m.DEFAULT_FIXTURE_CHOICE });
    },
    () => {},
  );
}

export const fixturesDriver: ToolDriver<FixturesTool> = {
  init: () => null,
  activate: loadFixtures,
  pointer: (c, _t, event) => onFixturePointer(c, event),
  // EZD-659: a pool or spa being dragged shows its rectangle from the first corner to the pointer.
  // EZD-645: a stair being placed shows the line from its bottom nosing to the pointer and its outline.
  frame: (c, t) => {
    const stair = stairState(t.state);
    if (stair !== null && stair.from !== null)
      return {
        ...EMPTY_FRAME,
        from: stair.from,
        to: stair.at,
        preview: stairPreview(c, stair),
        marker: c.lastSnap === null ? null : snapMarker(c.lastSnap, NO_CONTEXT),
        opening: null,
      };
    const corner = poolState(t.state)?.corner ?? null;
    return {
      ...EMPTY_FRAME,
      rect: corner !== null,
      from: corner?.at ?? null,
      to: corner === null ? null : (poolState(t.state)?.at ?? null),
      marker: c.lastSnap === null ? null : snapMarker(c.lastSnap, NO_CONTEXT),
      opening: null,
    };
  },
  // EZD-659: Esc drops a pool or spa half dragged, else ends the tool. EZD-645: or a stair half placed.
  escape: (c, t) => {
    if (poolState(t.state)?.corner != null || stairState(t.state)?.from != null) {
      c.tool = { id: 'fixtures', state: null };
      c.emitFrame();
      return;
    }
    c.selectTool(null);
  },
  floorSwitch: (c) => {
    c.tool = { id: 'fixtures', state: null };
  },
};
