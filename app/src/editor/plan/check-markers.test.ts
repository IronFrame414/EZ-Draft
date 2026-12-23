// EZD-3116 (AC-EZD-3116-1, -2): which objects of a run carry a check marker, and where. Expected places from the
// fixtures' geometry: a receptacle hosted 30" along a wall drawn (0,0) to (120,0) on its stored (left) face sits at
// (30, 0) (EZD-3013's worked example, electrical/hosted-device-pick.test.ts); the 60" x 96" room (0,0)-(60,96) has its
// label, so its marker, at its area centroid (30, 48); a fixture at its centre.
import { CURRENT_SCHEMA_VERSION, createWallData, type CheckResult } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { F1, uid } from '../tools/test-utils/fixtures';
import { checkMarkerTargets, markerPoint, presentTargets } from './check-markers';
import { createPlanController } from './controller';

const WALL = uid(0x3116_01);
const RECEPTACLE = uid(0x3116_02);
const ROOM = uid(0x3116_03);
const TOILET = uid(0x3116_04);
const PROJECT = uid(0x3116_05);

const v = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

const wall = (() => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: F1,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall fixture');
  return v('wall', made.data as unknown as Record<string, unknown>);
})();

const objects = (): Map<string, ObjectValue> =>
  new Map<string, ObjectValue>([
    [F1, v('floor', { name: 'Floor 1', order: 1 })],
    [WALL, wall],
    [
      RECEPTACLE,
      v('device', {
        geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset: 30, height: 16 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'receptacle_duplex' },
      }),
    ],
    [
      ROOM,
      v('room', {
        geometry: {
          boundary: [
            { x: 0, y: 0 },
            { x: 60, y: 0 },
            { x: 60, y: 96 },
            { x: 0, y: 96 },
          ],
        },
        status: 'new',
        level: F1,
        attributes: { name: 'Bath 2' },
      }),
    ],
    [
      TOILET,
      v('fixture', {
        geometry: { center: { x: 14.5, y: 82 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'toilet', width: 20, depth: 28 },
      }),
    ],
  ]);

export function result(
  ruleId: string,
  objectId: string,
  status: CheckResult['status'],
  o: Partial<CheckResult> = {},
): CheckResult {
  return {
    ruleId,
    code: 'NEC',
    edition: '2020',
    section: null,
    url: null,
    type:
      status === 'reminder' ? 'reminder' : status === 'cannot_check' ? 'needs_data' : 'automatic',
    status,
    severity: 'warning',
    objectId,
    objectType: 'device',
    unverified: false,
    ...o,
  };
}

// Two failing rules on the receptacle, one on the room; the toilet has only a cannot-check and a checklist result.
const RUN: CheckResult[] = [
  result('E-001', RECEPTACLE, 'fail'),
  result('E-002', RECEPTACLE, 'fail'),
  result('R-001', ROOM, 'fail', { objectType: 'room' }),
  result('P-001', TOILET, 'cannot_check', { objectType: 'fixture', need: 'height' }),
  result('P-002', TOILET, 'reminder', { objectType: 'fixture' }),
];

describe('EZD-3116 check marker targets', () => {
  it('AC-EZD-3116-1: two failing rules on a receptacle and one on a room give exactly two markers', () => {
    expect(checkMarkerTargets(RUN)).toEqual([
      { objectId: RECEPTACLE, count: 2 },
      { objectId: ROOM, count: 1 },
    ]);
  });

  it('AC-EZD-3116-1: an object with only cannot-check or checklist results has no marker', () => {
    const ids = checkMarkerTargets(RUN).map((t) => t.objectId);
    expect(ids).not.toContain(TOILET);
    expect(checkMarkerTargets(RUN.slice(3))).toEqual([]);
  });

  it('a rule listed twice for one object counts once; a project result marks nothing; ids match without case', () => {
    expect(
      checkMarkerTargets([
        result('E-001', RECEPTACLE, 'fail'),
        result('E-001', RECEPTACLE, 'fail'),
        result('E-002', RECEPTACLE.toUpperCase(), 'fail'),
        result('SW-002', PROJECT, 'fail', { objectType: 'project' }),
      ]),
    ).toEqual([{ objectId: RECEPTACLE, count: 2 }]);
  });

  it('a failing note on existing work marks its object, as it lists in the results', () => {
    expect(
      checkMarkerTargets([result('R-002', ROOM, 'fail', { severity: 'note', objectType: 'room' })]),
    ).toEqual([{ objectId: ROOM, count: 1 }]);
  });

  it('AC-EZD-3116-2: a deleted object loses its marker; a new run with no failures removes every marker', () => {
    const all = objects();
    const targets = checkMarkerTargets(RUN);
    expect(presentTargets(targets, all as Objects)).toEqual(targets);
    all.delete(RECEPTACLE);
    expect(presentTargets(targets, all as Objects)).toEqual([{ objectId: ROOM, count: 1 }]);
    expect(checkMarkerTargets([result('P-001', TOILET, 'reminder')])).toEqual([]);
    expect(checkMarkerTargets([])).toEqual([]);
  });
});

describe('EZD-3116 marker places', () => {
  it("AC-EZD-3116-1: the receptacle's marker is at its offset on the wall, the room's on the room", () => {
    const all = objects() as Objects;
    const p = markerPoint(all, RECEPTACLE, null);
    expect(p?.x).toBeCloseTo(30, 6);
    expect(p?.y).toBeCloseTo(0, 6);
    expect(markerPoint(all, ROOM, null)).toEqual({ x: 30, y: 48 });
    expect(markerPoint(all, TOILET, null)).toEqual({ x: 14.5, y: 82 });
  });

  it("a hosted device follows its wall: the wall's end moved to (0,120) puts it at (0, 30)", () => {
    const all = objects();
    const made = createWallData({
      start: { x: 0, y: 0 },
      end: { x: 0, y: 120 },
      level: F1,
      thicknessSide: 'right',
    });
    if (!made.ok) throw new Error('wall fixture');
    all.set(WALL, v('wall', made.data as unknown as Record<string, unknown>));
    const p = markerPoint(all as Objects, RECEPTACLE, null);
    expect(p?.x).toBeCloseTo(0, 6);
    expect(p?.y).toBeCloseTo(30, 6);
  });

  it('a wall at its middle; an object with no point of its own at the middle of what the plan draws of it', () => {
    const all = objects() as Objects;
    expect(markerPoint(all, WALL, null)).toEqual({ x: 60, y: 0 });
    const other = new Map<string, ObjectValue>([
      [uid(9), v('soffit', { geometry: {}, level: F1 })],
    ]);
    expect(
      markerPoint(other as Objects, uid(9), { minX: 10, minY: 20, maxX: 30, maxY: 60 }),
    ).toEqual({
      x: 20,
      y: 40,
    });
    expect(markerPoint(other as Objects, uid(9), null)).toBeNull();
  });
});

function makeFakeRoot() {
  return {
    start: vi.fn(async () => {}),
    resize: vi.fn(),
    setCamera: vi.fn(),
    invalidate: vi.fn(),
    stats: vi.fn(() => ({ frames: 0, drawCalls: 0 })),
    captureFrame: vi.fn(),
    unmount: vi.fn(),
  };
}

describe('EZD-3116 the plan handle reports what it draws of an object', () => {
  it('drawnBounds is the box of the drawn object, null once deleted; onDrawn hears each new drawing list', () => {
    const store = createModelStore({
      objects: new Map([
        [F1, objects().get(F1)!],
        [WALL, wall],
      ]),
    });
    const controller = createPlanController(
      { store },
      { createRoot: () => makeFakeRoot() as never, keys: new EventTarget() },
    );
    const b = controller.handle.drawnBounds?.(WALL.toUpperCase());
    expect(b?.minX).toBeCloseTo(0, 6);
    expect(b?.maxX).toBeCloseTo(120, 6);
    expect(controller.handle.drawnBounds?.(uid(0x3116_99))).toBeNull();

    const heard = vi.fn();
    const off = controller.handle.onDrawn!(heard);
    store.applyEdit([{ id: WALL, value: null }]);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(controller.handle.drawnBounds?.(WALL)).toBeNull();
    off();
    store.undo();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(controller.handle.drawnBounds?.(WALL)?.maxX).toBeCloseTo(120, 6);
    controller.dispose();
  });
});
