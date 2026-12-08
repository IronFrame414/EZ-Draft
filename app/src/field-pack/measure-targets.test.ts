// EZD-1406 (S17 "Plan canvas: tap point ... snaps to walls, corners and cabinets"; vault/build/assumptions/EZD-1406.md
// Settled "Snaps"): the snap targets the server sends with the pack. Expected outlines are worked by hand from the
// model in measure-test-model.ts (its header gives the sums).
import { describe, expect, it } from 'vitest';
import { measureTargets } from './measure-targets';
import { M_B15, M_B18, M_FLOOR, M_SB36, M_WALL, measureStored } from './measure-test-model';
import { parseObjects } from './plan/plan-drawing';

const corners = (outline: number[]) => {
  const out: string[] = [];
  for (let i = 0; i < outline.length; i += 2) out.push(`${outline[i]},${outline[i + 1]}`);
  return out.sort();
};

describe('EZD-1406 measure targets', () => {
  const targets = measureTargets(parseObjects(measureStored()))[M_FLOOR.toLowerCase()] ?? [];

  it('the wall is its outline between its faces, y 0 and y -4 1/2', () => {
    const wall = targets.find((t) => t.id === M_WALL);
    expect(wall).toMatchObject({ name: 'wall', code: null });
    expect(corners(wall!.outline)).toEqual(['0,-4.5', '0,0', '144,-4.5', '144,0'].sort());
  });

  it('each base box is its footprint with its name and code: SB36 is x 15 to 51, y 0 to 24', () => {
    const sb = targets.find((t) => t.id === M_SB36);
    expect(sb).toMatchObject({ name: 'sink_base', code: 'SB36' });
    expect(corners(sb!.outline)).toEqual(['15,0', '15,24', '51,0', '51,24'].sort());
    expect(targets.find((t) => t.id === M_B15)).toMatchObject({ name: 'base', code: 'B15' });
    expect(corners(targets.find((t) => t.id === M_B18)!.outline)).toEqual(['51,0', '51,24', '69,0', '69,24'].sort());
  });

  it('only walls and cabinets are targets (no floor or room)', () => {
    expect(targets.map((t) => t.id).sort()).toEqual([M_WALL, M_B15, M_SB36, M_B18].sort());
  });
});
