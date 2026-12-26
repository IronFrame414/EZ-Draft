// EZD-3153 (AC-EZD-3153-2): the Wall heights step's edits on the open model. Entering 9' sets every wall to 108 in.
// (9 x 12) as one undo step; then giving one wall 8' (96 in.) changes only that wall; a value that is not feet and
// inches is refused with the shared length message and changes nothing.
import { createWallData, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { applyWallHeights, readWallHeight, wallHeightRows } from './wall-heights';

const FLOOR = '00000000-0000-4000-8000-0000000000f1';
const UPPER = '00000000-0000-4000-8000-0000000000f2';
const wallId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function wall(
  n: number,
  level: string,
  start: [number, number],
  end: [number, number],
): [string, ObjectValue] {
  const made = createWallData({
    start: { x: start[0], y: start[1] },
    end: { x: end[0], y: end[1] },
    level,
  });
  if (!made.ok) throw new Error('wall');
  const data = { ...made.data, attributes: { ...made.data.attributes, number: n } };
  return [wallId(n), { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data }];
}

const model = () =>
  createModelStore({
    objects: new Map<string, ObjectValue>([
      [
        FLOOR,
        {
          type: 'floor',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { name: 'First floor', order: 1 },
        },
      ],
      [
        UPPER,
        {
          type: 'floor',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { name: 'Second floor', order: 2 },
        },
      ],
      wall(1, FLOOR, [0, 0], [120, 0]),
      wall(2, FLOOR, [120, 0], [120, 96]),
      wall(3, FLOOR, [120, 96], [0, 96]),
      wall(4, FLOOR, [0, 96], [0, 0]),
      wall(5, UPPER, [0, 0], [60, 0]),
    ]),
  });

const heights = (store: ReturnType<typeof model>) =>
  wallHeightRows(store.getState().objects).map((r) => [r.number, r.height]);

describe('EZD-3153 Wall heights step', () => {
  it("lists the first floor's walls by number with their heights (the default 96 in.)", () => {
    expect(heights(model())).toEqual([
      [1, 96],
      [2, 96],
      [3, 96],
      [4, 96],
    ]);
  });

  it("AC-EZD-3153-2: 9' sets every wall to 108 in. as one undo step; then 8' on one wall changes only that wall", () => {
    const store = model();
    const ids = wallHeightRows(store.getState().objects).map((r) => r.id);
    expect(applyWallHeights(store, ids, "9'")).toEqual({ ok: true, changed: 4 });
    expect(heights(store)).toEqual([
      [1, 108],
      [2, 108],
      [3, 108],
      [4, 108],
    ]);
    expect(store.getState().past).toHaveLength(1);

    expect(applyWallHeights(store, [wallId(2)], "8'")).toEqual({ ok: true, changed: 1 });
    expect(heights(store)).toEqual([
      [1, 108],
      [2, 96],
      [3, 108],
      [4, 108],
    ]);
    expect(store.getState().past).toHaveLength(2);
    // The wall on the second floor is not one of the step's walls.
    expect(
      (store.getState().objects.get(wallId(5))!.data as { attributes: { height: number } })
        .attributes.height,
    ).toBe(96);

    // One Undo takes back the one wall; a second takes back all four at once.
    store.undo();
    expect(heights(store)).toEqual([
      [1, 108],
      [2, 108],
      [3, 108],
      [4, 108],
    ]);
    store.undo();
    expect(heights(store)).toEqual([
      [1, 96],
      [2, 96],
      [3, 96],
      [4, 96],
    ]);
  });

  it('AC-EZD-3153-2: a value that is not feet and inches is refused with a message and changes nothing', () => {
    const store = model();
    const ids = wallHeightRows(store.getState().objects).map((r) => r.id);
    for (const text of ['tall', '', "0'"]) {
      expect(applyWallHeights(store, ids, text)).toEqual({
        ok: false,
        messageKey: 'office.length.refused',
      });
    }
    expect(store.getState().past).toHaveLength(0);
    expect(heights(store)).toEqual([
      [1, 96],
      [2, 96],
      [3, 96],
      [4, 96],
    ]);
  });

  it("reads feet and inches as the other length fields do: 9' is 108, 8'6 is 102, 100\" is 100", () => {
    expect(readWallHeight("9'")).toEqual({ ok: true, inches: 108 });
    expect(readWallHeight("8'6")).toEqual({ ok: true, inches: 102 });
    expect(readWallHeight('100"')).toEqual({ ok: true, inches: 100 });
  });
});
