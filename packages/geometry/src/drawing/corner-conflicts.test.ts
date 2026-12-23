// EZD-3021 (2.5D build spec "Cabinet placement on a wall", last bullet: corner conflicts are flagged, not blocked;
// AC-EZD-3021-3). Wall 1 runs east (0,0) to (120,0) and wall 2 north (120,0) to (120,96), thickness outside the room,
// so the corner is (120,0) and wall 2's inside face starts at its start. A B24 on wall 1 at offset 96 ends at the
// corner. An 18" base clicked at 19 on wall 2 lands at 19 - 18/2 = 10, more than the 8" snap from the inside end at 0
// and clear of every cabinet on wall 2's face, so placement returns ok at 10; that box is 10" from the corner, inside
// the B24's 24" depth, so the plan then holds one marker: the engineer note's warning triangle centred on the corner.
import { describe, expect, it } from 'vitest';
import { placeCabinetOnWall } from '../cabinets/placement';
import type { CabinetRunMember } from '../cabinets/run';
import type { CabinetGroup, ModelObject } from '../schema';
import { createWallData, type WallObject } from '../walls/wall';
import { CORNER_CONFLICT_MARKER_PREFIX, cornerConflictMarkerItems, engineerMark } from './build';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const W1 = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f41';
const W2 = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f42';
const W3 = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f43';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
): WallObject => {
  const made = createWallData({ start, end, level: LEVEL, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  return { id, type: 'wall', data: made.data };
};

const box = (
  wallId: string,
  group: CabinetGroup,
  width: number,
  offset: number,
): CabinetRunMember => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    geometry: { host: { kind: 'wall', wallId, side: 'left' }, offset },
    status: 'new',
    level: LEVEL,
    attributes: {
      code: 'B',
      boxType: 'base',
      width,
      depth: 24,
      height: 34.5,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group,
      counter: true,
    },
  },
});

const markers = (items: ReturnType<typeof cornerConflictMarkerItems>) =>
  new Set(items.map((i) => i.objectId));

describe('EZD-3021 corner conflict marker (AC-EZD-3021-3)', () => {
  it('placement still succeeds and the plan then holds one marker at the corner', () => {
    const model: ModelObject[] = [
      wall(W1, { x: 0, y: 0 }, { x: 120, y: 0 }),
      wall(W2, { x: 120, y: 0 }, { x: 120, y: 96 }),
      box(W1, 'base', 24, 96),
    ];
    const placed = placeCabinetOnWall({
      objects: model,
      wallId: W2,
      side: 'left',
      group: 'base',
      width: 18,
      boxHeight: 34.5,
      clickOffset: 19,
    });
    expect(placed).toEqual({ ok: true, offset: 10, snapped: false });
    expect(cornerConflictMarkerItems(model, LEVEL)).toEqual([]);

    const after = [...model, box(W2, 'base', 18, 10)];
    const items = cornerConflictMarkerItems(after, LEVEL);
    expect(markers(items).size).toBe(1);
    expect([...markers(items)][0]!.startsWith(CORNER_CONFLICT_MARKER_PREFIX)).toBe(true);
    const t = engineerMark({ x: 120, y: 0 });
    expect(items).toEqual(
      [0, 1, 2].map((i) => ({
        layer: 'flagged',
        objectId: [...markers(items)][0],
        kind: 'line',
        role: 'cut',
        from: t[i],
        to: t[(i + 1) % 3],
      })),
    );
  });

  it('draws one marker per corner when two pairs meet at the same corner', () => {
    const model: ModelObject[] = [
      wall(W1, { x: 0, y: 0 }, { x: 120, y: 0 }),
      wall(W2, { x: 120, y: 0 }, { x: 120, y: 96 }),
      box(W1, 'base', 24, 96),
      box(W2, 'base', 9, 0),
      box(W2, 'base', 9, 9),
    ];
    expect(markers(cornerConflictMarkerItems(model, LEVEL)).size).toBe(1);
    expect(cornerConflictMarkerItems(model, LEVEL)).toHaveLength(3);
  });

  it('draws a marker at each corner that has a conflict', () => {
    const model: ModelObject[] = [
      wall(W1, { x: 0, y: 0 }, { x: 120, y: 0 }),
      wall(W2, { x: 120, y: 0 }, { x: 120, y: 96 }),
      wall(W3, { x: 120, y: 96 }, { x: 0, y: 96 }),
      box(W1, 'base', 24, 96),
      box(W2, 'base', 24, 0),
      box(W2, 'base', 24, 72), // 72 to 96: ends at the corner (120,96)
      box(W3, 'base', 24, 12), // 12" from that corner along wall 3
    ];
    expect(markers(cornerConflictMarkerItems(model, LEVEL)).size).toBe(2);
  });
});
