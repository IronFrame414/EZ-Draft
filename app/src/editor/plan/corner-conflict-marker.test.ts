// EZD-3021 (2.5D build spec "Cabinet placement on a wall", last bullet; AC-EZD-3021-3): the working plan's drawing list
// holds one corner conflict marker at the corner, the marker's hover lookup finds it, and the input surface carries
// the hover text while the pointer is over it. Fixture by hand: walls (0,0)-(120,0) and (120,0)-(120,96), thickness
// outside the room, so the corner is (120,0); a 24"-deep base 96 to 120 on wall 1 and an 18" base 10 to 28 on wall 2
// (10" from the corner, inside the 24" depth). The marker is the engineer note's triangle (12" a side) on the corner.
import {
  CURRENT_SCHEMA_VERSION,
  engineerMark,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { placeCabinetOnWall } from '@ezdraft/geometry/cabinets';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { baseObjects, F1, uid, withWalls } from '../tools/test-utils/fixtures';
import { planDrawingList } from './batches';
import { cornerConflictMarkerAt } from './hover';
import { bindCornerConflictTitle } from './PlanCanvas';
import type { PlanController } from './controller';

const pt = (x: number, y: number): Point => ({ x, y });

const base = (wallId: string, width: number, offset: number): ObjectValue => ({
  type: 'cabinet_box',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { host: { kind: 'wall', wallId, side: 'left' }, offset },
    status: 'new',
    level: F1,
    attributes: {
      code: `B${width}`,
      boxType: 'base',
      width,
      depth: 24,
      height: 34.5,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group: 'base',
      counter: true,
    },
  },
});

const model = (wall2Offset: number) => {
  const objects = withWalls(baseObjects(), 1, [pt(0, 0), pt(120, 0), pt(120, 96)], false);
  objects.set(uid(10), base(uid(1), 24, 96));
  objects.set(uid(11), base(uid(2), 18, wall2Offset));
  return objects;
};

const parsed = (objects: ReturnType<typeof model>): ModelObject[] =>
  [...objects].flatMap(([id, v]) => {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    return r.ok ? [r.object] : [];
  });

const markerItems = (objects: ReturnType<typeof model>) =>
  (planDrawingList(objects, {}, null, null)?.items ?? []).filter((i) =>
    i.objectId.startsWith('corner-conflict:'),
  );

describe('EZD-3021 corner conflict marker on the working plan', () => {
  it('holds one marker, the warning triangle on the flagged layer at the corner', () => {
    const items = markerItems(model(10));
    expect(new Set(items.map((i) => i.objectId)).size).toBe(1);
    const t = engineerMark(pt(120, 0));
    expect(items).toEqual(
      [0, 1, 2].map((i) => ({
        layer: 'flagged',
        objectId: items[0]!.objectId,
        kind: 'line',
        role: 'cut',
        from: t[i],
        to: t[(i + 1) % 3],
      })),
    );
  });

  it('placement on wall 2 still returns ok and the plan then holds one marker (AC-EZD-3021-3)', () => {
    // An 18" base clicked at 19 lands at 19 - 9 = 10: more than the 8" snap from the inside end at 0.
    const objects = withWalls(baseObjects(), 1, [pt(0, 0), pt(120, 0), pt(120, 96)], false);
    objects.set(uid(10), base(uid(1), 24, 96));
    const placed = placeCabinetOnWall({
      objects: parsed(objects),
      wallId: uid(2),
      side: 'left',
      group: 'base',
      width: 18,
      boxHeight: 34.5,
      clickOffset: 19,
    });
    expect(placed).toEqual({ ok: true, offset: 10, snapped: false });
    if (!placed.ok) return;
    objects.set(uid(11), base(uid(2), 18, placed.offset));
    expect(new Set(markerItems(objects).map((i) => i.objectId)).size).toBe(1);
  });

  it('holds no marker when the wall 2 base starts 24" from the corner', () => {
    expect(markerItems(model(24))).toEqual([]);
  });

  it('the hover lookup finds the marker at the corner and nothing away from it', () => {
    const list = planDrawingList(model(10), {}, null, null);
    expect(cornerConflictMarkerAt(list, pt(120, 0), 1)).toMatch(/^corner-conflict:/);
    expect(cornerConflictMarkerAt(list, pt(60, 48), 1)).toBeNull();
    expect(
      cornerConflictMarkerAt(planDrawingList(model(24), {}, null, null), pt(120, 0), 1),
    ).toBeNull();
    expect(cornerConflictMarkerAt(null, pt(120, 0), 1)).toBeNull();
  });

  it('the input surface carries the hover text only while the pointer is over the marker', () => {
    let listener: ((p: Point | null) => void) | null = null;
    const handle = {
      onCursorChange: (fn: (p: Point | null) => void) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
      cornerConflictAt: (p: Point) => p.x === 120 && p.y === 0,
    } as unknown as PlanController['handle'];
    const el = { title: '' };
    const off = bindCornerConflictTitle(handle, el, 'Conflict');
    listener!(pt(120, 0));
    expect(el.title).toBe('Conflict');
    listener!(pt(0, 0));
    expect(el.title).toBe('');
    listener!(pt(120, 0));
    listener!(null);
    expect(el.title).toBe('');
    off();
    expect(listener).toBeNull();
  });
});
