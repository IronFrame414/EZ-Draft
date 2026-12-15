// EZD-2114 AC-EZD-2114-1, -3: a placed duct run is in the pick index by the outline it draws; a hidden or locked
// Mechanical layer leaves it out. Expected values from vault/build/assumptions/EZD-743.md (Settled: a double line at
// the duct width, round ducts at their diameter; the Mechanical layer) and EZD-731 (air handler 22" x 22", supply
// register 10" x 4"); S03 "smallest object under the cursor" (Q-0630 row 8).
// By hand: an air handler at (0, 0) covers -11..11 both ways (area 484); a supply register at (96, 60) covers x 91..101,
// y 58..62 (area 40). The 8" round run (0, 0) -> (0, 60) -> (96, 60) is a band 4" each side of its centreline, area
// (60 + 96) x 8 = 1248, so at the register's centre the register (40) picks first, then the run; at the air handler's
// centre the air handler (484) first, then the run. (3, 30) is inside the band; (20, 30) is 16" from its side.
import { describe, expect, it } from 'vitest';
import type { PhaseEyes } from '../../lib/plan/phase-view';
import { createLayerSetting, type LayerPhase } from '../layers/layer-setting';
import { mechanicalChoice, placeFixture } from '../tools/fixture-tool';
import { ductRunChange } from '../tools/model-changes';
import { applyChanges, baseObjects, F1, uid } from '../tools/test-utils/fixtures';
import { createPickIndex } from './pick-index';

const AH = uid(1);
const REG = uid(2);
const RUN = uid(4);

const ALL_ON: PhaseEyes = { existing: true, demo: true, new: true };
function phase(): LayerPhase {
  return {
    get: () => ({ eyes: ALL_ON }),
    version: () => 0,
    setEye: () => {},
    subscribe: () => () => {},
  };
}

const hvac = (id: string, kind: 'air_handler' | 'supply', x: number, y: number) => {
  const c = placeFixture(mechanicalChoice(kind), { x, y }, {
    level: F1,
    objects: [],
    newId: () => id,
    status: 'new',
  });
  expect(c).not.toBeNull();
  return c!;
};

function world() {
  return applyChanges(baseObjects(), [
    hvac(AH, 'air_handler', 0, 0),
    hvac(REG, 'supply', 96, 60),
    ductRunChange({
      id: RUN,
      type: 'duct_run',
      data: {
        geometry: {
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 60 },
            { x: 96, y: 60 },
          ],
        },
        status: 'new',
        level: F1,
        attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId: AH, endId: REG },
      },
    }),
  ]);
}

const low = (ids: string[]) => ids.map((i) => i.toLowerCase());

describe('EZD-2114 duct runs in the pick index', () => {
  it('AC-EZD-2114-1 a click on the run picks it, inside its band', () => {
    const pick = createPickIndex();
    pick.sync(world(), F1, []);
    expect(pick.has(RUN)).toBe(true);
    expect(low(pick.pick({ x: 0, y: 30 }, 4))).toEqual([RUN]);
    expect(low(pick.pick({ x: 3, y: 30 }, 4))).toEqual([RUN]);
    expect(low(pick.pick({ x: 50, y: 63 }, 4))).toEqual([RUN]);
    expect(pick.pick({ x: 20, y: 30 }, 4)).toEqual([]);
  });

  it('AC-EZD-2114-1 the register and air handler at its ends still pick first', () => {
    const pick = createPickIndex();
    pick.sync(world(), F1, []);
    expect(low(pick.pick({ x: 96, y: 60 }, 4))).toEqual([REG, RUN]);
    expect(low(pick.pick({ x: 0, y: 0 }, 4))).toEqual([AH, RUN]);
  });

  it('AC-EZD-2114-1 a box around the run takes it', () => {
    const pick = createPickIndex();
    pick.sync(world(), F1, []);
    const inside = low(pick.inRect({ minX: -20, minY: -20, maxX: 120, maxY: 80 }, 'inside'));
    expect(inside).toContain(RUN);
    expect(low(pick.inRect({ minX: -2, minY: 20, maxX: 2, maxY: 40 }, 'touch'))).toEqual([RUN]);
  });

  it('AC-EZD-2114-1 a moved corner is picked where it now is; a deleted run is gone', () => {
    const pick = createPickIndex();
    const objects = world();
    pick.sync(objects, F1, []);
    const moved = applyChanges(objects, [
      ductRunChange({
        id: RUN,
        type: 'duct_run',
        data: {
          geometry: {
            points: [
              { x: 0, y: 0 },
              { x: 48, y: 30 },
              { x: 96, y: 60 },
            ],
          },
          status: 'new',
          level: F1,
          attributes: { kind: 'supply', size: { shape: 'round', diameter: 8 }, startId: AH, endId: REG },
        },
      }),
    ]);
    pick.sync(moved, F1, [RUN]);
    expect(pick.pick({ x: 0, y: 30 }, 4)).toEqual([]);
    expect(low(pick.pick({ x: 24, y: 15 }, 4))).toEqual([RUN]);
    const gone = applyChanges(moved, [{ id: RUN, value: null }]);
    pick.sync(gone, F1, [RUN]);
    expect(pick.has(RUN)).toBe(false);
  });

  it('AC-EZD-2114-3 a locked or hidden Mechanical layer leaves the run unselectable', () => {
    const objects = world();
    const layers = createLayerSetting(phase());
    const pick = createPickIndex();
    pick.sync(objects, F1, [], layers.selectable);
    expect(pick.has(RUN)).toBe(true);
    layers.setLock('mechanical', true);
    pick.sync(objects, F1, [], layers.selectable);
    expect(pick.has(RUN)).toBe(false);
    expect(pick.pick({ x: 0, y: 30 }, 4)).toEqual([]);
    expect(pick.all().map((i) => i.toLowerCase())).not.toContain(RUN);
    layers.setLock('mechanical', false);
    layers.setMechanicalEye(false);
    pick.sync(objects, F1, [], layers.selectable);
    expect(pick.has(RUN)).toBe(false);
    layers.setMechanicalEye(true);
    pick.sync(objects, F1, [], layers.selectable);
    expect(pick.has(RUN)).toBe(true);
  });
});
