// EZD-629 (catalog P-128, P-140, P-141, P-152, P-162, P-174; vault/build/assumptions/EZD-629.md): the plan geometry and
// code tables the Plumbing (3 of 3) rules read. Numbers from the catalog's check text.
import { describe, expect, it } from 'vitest';
import type { ModelObject, Point } from '../../../schema';
import { branchDfuLimit } from '../../../plumbing/diagram';
import { wallObj, uid } from '../../../rooms/test-utils/fixtures';
import {
  awayFromWalls,
  backToBack,
  buildingDrainDfuLimit,
  fixtureBack,
  showerTrapIn,
  trapArmLimitFt,
} from './index';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
const fx = (center: Point, axis: Point, depth = 28): Fixture =>
  ({
    id: uid(1),
    type: 'fixture',
    data: { geometry: { center, axis }, status: 'new', level: 'L1', attributes: { kind: 'toilet', width: 20, depth } },
  }) as unknown as Fixture;

describe('EZD-629 plumbing (3 of 3) geometry', () => {
  it('a fixture\'s back is the middle of its back edge, as EZD-729 places its supply', () => {
    expect(fixtureBack(fx({ x: 60, y: 50 }, { x: 1, y: 0 }))).toEqual({ x: 60, y: 64 });
    expect(fixtureBack(fx({ x: 60, y: 78 }, { x: -1, y: 0 }))).toEqual({ x: 60, y: 64 });
  });

  it('P-128: two toilets facing opposite ways with backs within 12 in. are back to back', () => {
    const a = fx({ x: 60, y: 50 }, { x: 1, y: 0 });
    expect(backToBack(a, fx({ x: 60, y: 78 }, { x: -1, y: 0 }))).toBe(true);
    // Backs 12 in. apart (a 12 in. wall) still; 13 in. not.
    expect(backToBack(a, fx({ x: 60, y: 90 }, { x: -1, y: 0 }))).toBe(true);
    expect(backToBack(a, fx({ x: 60, y: 91 }, { x: -1, y: 0 }))).toBe(false);
    // Facing the same way.
    expect(backToBack(a, fx({ x: 60, y: 50 }, { x: 1, y: 0 }))).toBe(false);
  });

  it('P-162: a sink whose back is more than 12 in. from every wall stands in an island', () => {
    const sink = fx({ x: 60, y: 60 }, { x: 1, y: 0 }, 22); // back edge at y = 71
    const along = (y: number) => [wallObj(uid(2), { x: 0, y }, { x: 240, y })];
    expect(awayFromWalls(sink, along(83))).toBe(false);
    expect(awayFromWalls(sink, along(84))).toBe(true);
  });

  it('P-140: 1-1/2 in. branch 3, 2 in. 6, 2-1/2 in. 12, 3 in. 20, 4 in. 160; a size between rows takes the smaller', () => {
    expect([1.5, 2, 2.5, 3, 4].map(branchDfuLimit)).toEqual([3, 6, 12, 20, 160]);
    expect(branchDfuLimit(3.5)).toBe(20);
    expect(branchDfuLimit(1.25)).toBeNull();
  });

  it('P-141: at 1/4 in. per ft 2 in. 21, 2-1/2 in. 24, 3 in. 42, 4 in. 216; at 1/8 in. per ft 3 in. 36, 4 in. 180', () => {
    expect([2, 2.5, 3, 4].map((s) => buildingDrainDfuLimit(s, 0.25))).toEqual([21, 24, 42, 216]);
    expect([3, 4].map((s) => buildingDrainDfuLimit(s, 0.125))).toEqual([36, 180]);
    expect(buildingDrainDfuLimit(2, 0.125)).toBeNull();
    expect(buildingDrainDfuLimit(3, 0.1)).toBeNull();
  });

  it('P-152: 1-1/4 in. trap 5 ft, 1-1/2 in. 6, 2 in. 8, 3 in. 12, 4 in. 16', () => {
    expect([1.25, 1.5, 2, 3, 4].map(trapArmLimitFt)).toEqual([5, 6, 8, 12, 16]);
    expect(trapArmLimitFt(1)).toBeNull();
  });

  it('P-174: shower 5.7 gpm or less 1-1/2 in., to 12.3 gpm 2 in., to 25.8 gpm 3 in., to 55.6 gpm 4 in.', () => {
    expect([5.7, 5.8, 12.3, 12.4, 25.8, 25.9, 55.6].map(showerTrapIn)).toEqual([1.5, 2, 2, 3, 3, 4, 4]);
  });
});
