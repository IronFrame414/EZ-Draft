// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602" (b): "the load calc's catalog step
// reads the linked item's install_specs volts and amps"; assumptions EZD-607 "Rating order"; S06 Load calc line rows).
// The EZD-608 house (the 09a worked example, load-calc-view.test.ts) with its typed dishwasher taken out and a drawn
// dishwasher placed from the catalog instead, linked to an item rated 120 V x 10 A = 1,200 VA, the 09a dishwasher: the
// fixed appliances line is 09a's 6,120 VA and the total 09a's 35,868 VA. With only the 1,500 VA company default the
// line is (1,500 + 960 + 1,500 + 4,500) x 75% = 6,345 VA and the total 36,093 VA.
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { uid } from '../tools/test-utils/fixtures';
import { dwellingLoads } from './existing-panel';
import { loadCalcView, type LoadCalcView } from './load-calc-view';
import { electricalObjects, PANEL_A } from './test-fixture';

const ITEM = 'a0000000-0000-4000-8000-000000000001';
const DW = uid(990);

const OTHER_LOADS = [
  { id: 'disp', name: 'Disposal', kind: 'fixed_appliance' as const, va: 960, motor: true },
  { id: 'mw', name: 'Microwave', kind: 'fixed_appliance' as const, va: 1500 },
  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance' as const, va: 4500 },
  { id: 'dry', name: 'Dryer', kind: 'dryer' as const, va: 4000 },
  { id: 'rng', name: 'Range', kind: 'range' as const, va: 12000 },
  { id: 'heat', name: 'Heat strips', kind: 'heating' as const, va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling' as const, va: 4200, motor: true },
];
const calc = {
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: OTHER_LOADS,
  overrides: {},
};

function house(): Map<string, ObjectValue> {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, v]) => v.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.serviceSize = 200;
  attrs.loadCalc = calc;
  objects.set(PANEL_A, panel);
  const level = (panel.data as { level: string }).level;
  objects.set(DW, {
    type: 'fixture',
    schemaVersion: 7,
    data: {
      geometry: { center: { x: 40, y: 12 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level,
      attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: ITEM },
    },
  });
  return objects;
}

const done = (v: LoadCalcView) => {
  if (v.state !== 'done') throw new Error(JSON.stringify(v));
  return v;
};

describe('EZD-1602 a fixture placed from the catalog rates from its item', () => {
  it('the drawn dishwasher carries its catalog link into the load', () => {
    const load = dwellingLoads(house(), PANEL_A, calc as never).find((l) => l.id === DW);
    expect(load).toMatchObject({ applianceType: 'dishwasher', va: null, catalogItemId: ITEM });
  });

  it("the item's 1,200 VA comes before the 1,500 VA default: 09a's 6,120 VA line and 35,868 VA total", () => {
    const v = done(loadCalcView(house(), { dishwasher: 1500, [`catalog:${ITEM}`]: 1200 }, null));
    const fixed = v.lines.find((l) => l.key === 'fixed_appliances')!;
    expect(fixed.va).toBe(6120);
    expect(fixed.loads.find((r) => r.id === DW)?.va).toBe(1200);
    expect(v.totalVa).toBe(35868);
  });

  it('with no rating on the item the company default rates it', () => {
    const v = done(loadCalcView(house(), { dishwasher: 1500 }, null));
    expect(v.lines.find((l) => l.key === 'fixed_appliances')!.va).toBe(6345);
    expect(v.totalVa).toBe(36093);
  });
});
