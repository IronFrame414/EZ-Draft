// EZD-3021 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", last bullet; AC-EZD-3021-1,
// -2). Expected values are the ACs': two walls meet at a corner; a base cabinet 24" deep on wall 1 ends at the corner
// and a base cabinet on wall 2 starts 10" from it, inside the first one's 24" depth, so they conflict; starting 24"
// from the corner it only touches that depth and is clear. A 12"-deep wall cabinet and a base cabinet are in different
// zones and never conflict. The room: wall 1 runs east (0,0) to (120,0), wall 2 north (120,0) to (120,96), both with
// their thickness outside the room ('right'), so the stored lines are the inside faces and the corner is (120,0).
import { describe, expect, it } from 'vitest';
import type { CabinetGroup, ModelObject } from '../schema';
import { createWallData, type WallObject } from '../walls/wall';
import type { CabinetRunMember } from './run';
import { cornerConflicts } from './zones';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const OTHER_LEVEL = '44234c39-7f4e-4f09-8b77-92e9c457f84b';
const W1 = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f41';
const W2 = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f42';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  level = LEVEL,
): WallObject => {
  const made = createWallData({ start, end, level, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  return { id, type: 'wall', data: made.data };
};

const box = (
  wallId: string,
  group: CabinetGroup,
  width: number,
  offset: number,
  opts: { depth?: number; height?: number; level?: string } = {},
): CabinetRunMember => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    geometry: { host: { kind: 'wall', wallId, side: 'left' }, offset },
    status: 'new',
    level: opts.level ?? LEVEL,
    attributes: {
      code: 'X',
      boxType: group === 'wall' ? 'wall' : group === 'tall' ? 'tall' : 'base',
      width,
      depth: opts.depth ?? (group === 'wall' ? 12 : 24),
      height: opts.height ?? (group === 'wall' ? 30 : group === 'tall' ? 84 : 34.5),
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group,
      counter: group === 'base',
    },
  },
});

const walls = (): ModelObject[] => [
  wall(W1, { x: 0, y: 0 }, { x: 120, y: 0 }),
  wall(W2, { x: 120, y: 0 }, { x: 120, y: 96 }),
];

describe('EZD-3021 cornerConflicts (AC-EZD-3021-1)', () => {
  it('flags a base on wall 2 starting 10" from the corner against a 24"-deep base ending there', () => {
    const a = box(W1, 'base', 24, 96); // 96 to 120: ends at the corner
    const b = box(W2, 'base', 18, 10); // 10" from the corner, inside a's 24" depth
    const found = cornerConflicts([...walls(), a, b], LEVEL);
    expect(found).toEqual([{ zone: 'floor', a: a.id, b: b.id, corner: { x: 120, y: 0 } }]);
  });

  it('returns nothing when the base on wall 2 starts 24" from the corner', () => {
    const a = box(W1, 'base', 24, 96);
    const b = box(W2, 'base', 18, 24);
    expect(cornerConflicts([...walls(), a, b], LEVEL)).toEqual([]);
  });

  it('reads the level case-insensitively and skips walls on another level', () => {
    const a = box(W1, 'base', 24, 96);
    const b = box(W2, 'base', 18, 10);
    expect(cornerConflicts([...walls(), a, b], LEVEL.toUpperCase())).toHaveLength(1);
    expect(cornerConflicts([...walls(), a, b], OTHER_LEVEL)).toEqual([]);
  });

  it('flags two wall cabinets crossing at the corner in the upper zone', () => {
    const a = box(W1, 'wall', 30, 90); // 90 to 120, 12" deep
    const b = box(W2, 'wall', 30, 6); // 6" from the corner, inside a's 12" depth
    expect(cornerConflicts([...walls(), a, b], LEVEL)).toEqual([
      { zone: 'upper', a: a.id, b: b.id, corner: { x: 120, y: 0 } },
    ]);
    const c = box(W2, 'wall', 30, 12); // starts at a's 12" depth: touches only
    expect(cornerConflicts([...walls(), a, c], LEVEL)).toEqual([]);
  });

  it('flags a tall cabinet against a wall cabinet whose bottom is below its top', () => {
    const tall = box(W1, 'tall', 24, 96); // 0 to 84
    const upper = box(W2, 'wall', 30, 6); // hangs 54 to 84
    expect(cornerConflicts([...walls(), tall, upper], LEVEL)).toEqual([
      { zone: 'upper', a: tall.id, b: upper.id, corner: { x: 120, y: 0 } },
    ]);
  });

  it('does not compare cabinets on walls that do not meet', () => {
    const far = wall(W2, { x: 200, y: 0 }, { x: 200, y: 96 });
    const a = box(W1, 'base', 24, 96);
    const b = box(W2, 'base', 18, 0);
    expect(cornerConflicts([walls()[0]!, far, a, b], LEVEL)).toEqual([]);
  });
});

describe('EZD-3021 cornerConflicts (AC-EZD-3021-2)', () => {
  it('a 12"-deep wall cabinet ending at the corner and a base starting at it are not a conflict', () => {
    const a = box(W1, 'wall', 30, 90);
    const b = box(W2, 'base', 24, 0);
    expect(cornerConflicts([...walls(), a, b], LEVEL)).toEqual([]);
  });
});
