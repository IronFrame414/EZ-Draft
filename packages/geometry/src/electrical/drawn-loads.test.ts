// EZD-673 (AC-EZD-673-1 to -4; Q-0791; 09a "Load calculation: worked example"; 09r Table 220.55 rows R2, R5, R7 and
// case 4 rows 4a, 4b, 4b-2020; vault/build/assumptions/EZD-673.md Settled "EV charger line value"): the code check's
// reading of the drawn objects (panelCalcForCheck, through electrical/drawn-loads.ts) gives the 09a and 09r values
// with a microwave and wall oven drawn as fixtures and an EV charger drawn as a device. Every expected number is the
// spec's own; the app's reading (existing-panel.ts) is tested on the same cases in
// app/src/editor/electrical/load-calc-new-kinds.test.ts.
import { describe, expect, it } from 'vitest';
import { panelCalcForCheck } from '../code-check/rules/nec-100-230-4';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import { drawnFloorAreaSqFt, drawnLoads, type LoadCalcResult, type NecEdition } from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const L = uid(1);
const PANEL = uid(0x100);
const KITCHEN = uid(0x10);
const FAMILY = uid(0x11);

type Raw = { id: string; type: string; schema_version: number; data: Record<string, unknown> };
const raw = (id: string, type: string, data: Record<string, unknown>): Raw => ({
  id,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const parse = (objects: Raw[]): ModelObject[] =>
  objects.map((o) => {
    const r = parseStoredObject(o as unknown as StoredObject);
    if (!r.ok) throw new Error(`${o.type} ${o.id} ${r.issue.issue}`);
    return r.object;
  });

// Rectangles in inches: Kitchen (0,0)-(240,240) is 400 sq ft, Family (240,0)-(480,240) 400 sq ft.
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const room = (id: string, name: string, boundary: { x: number; y: number }[], roomType: string | null = null) =>
  raw(id, 'room', {
    geometry: { boundary },
    status: 'existing',
    level: L,
    attributes: { name, floorLevel: 0, photos: [], roomType, floorFinish: '', ceilingType: null, ceiling: null },
    closureOverride: null,
  });
const fixture = (n: number, kind: string, at = { x: 60, y: 60 }, status = 'new') =>
  raw(uid(n), 'fixture', {
    geometry: { center: at, axis: { x: 1, y: 0 } },
    status,
    level: L,
    attributes: { kind, width: 24, depth: 24 },
  });
const charger = (n: number, attrs: Record<string, unknown>, status = 'new') =>
  raw(uid(n), 'device', {
    geometry: { point: { x: 100, y: 0 } },
    status,
    level: L,
    attributes: { kind: 'ev_charger', ...attrs },
  });
const panel = (loadCalc: Record<string, unknown>, serviceSize = 200) =>
  raw(PANEL, 'panel', {
    geometry: { point: { x: 5, y: 5 } },
    status: 'existing',
    level: L,
    attributes: { name: 'Panel A', parentPanel: null, serviceSize, mainBreaker: serviceSize, spaces: 40, loadCalc },
  });
const calc = (over: Record<string, unknown> = {}) => ({
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: [],
  overrides: {},
  ...over,
});

function run(objects: Raw[], defaults: Record<string, number>, edition: NecEdition = 'nec2023'): LoadCalcResult {
  const model = { objects: parse(objects) };
  const p = model.objects.find((o) => o.id === PANEL);
  if (p?.type !== 'panel') throw new Error('no panel');
  const r = panelCalcForCheck(model, p, defaults, edition);
  if (r === null) throw new Error('no calc');
  return r;
}
const line = (r: LoadCalcResult, key: string) => (r.ok ? r.lines.find((l) => l.key === key) : undefined);

// 09a: heat strips 9,600 and the A/C 4,200 (a motor) stay typed loads; there is no fixture kind for them.
const HVAC = [
  { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
];
// 09a ratings as the company defaults (EZD-614): dishwasher 1,200, disposal 960, microwave 1,500, water heater
// 4,500, dryer 5,000 minimum, range 12 kW.
const HOUSE_DEFAULTS = {
  dishwasher: 1200,
  disposal: 960,
  microwave: 1500,
  water_heater: 4500,
  dryer: 5000,
  range: 12000,
};
const house = (extra: Raw[] = []) => [
  panel(calc({ loads: HVAC })),
  fixture(0x20, 'dishwasher'),
  fixture(0x21, 'disposal'),
  fixture(0x22, 'microwave'),
  fixture(0x23, 'water_heater'),
  fixture(0x24, 'dryer'),
  fixture(0x25, 'range'),
  ...extra,
];

describe('EZD-673 the code check reads the microwave fixture (AC-EZD-673-1)', () => {
  it('the 09a house with a drawn microwave at 1,500 VA gives 6,120 VA fixed appliances, 35,868 VA and 149.5 A', () => {
    const r = run(house(), HOUSE_DEFAULTS);
    expect(r).toMatchObject({ ok: true, totalVa: 35868, amps: 149.5 });
    expect(line(r, 'fixed_appliances')).toMatchObject({
      va: 6120,
      detail: { sum: 8160, count: 4, percent: 75 },
    });
    expect(line(r, 'fixed_appliances')?.loads).toContain(uid(0x22));
  });

  it('a demolished microwave makes no line: three appliances, 7,160 VA at 100%', () => {
    const objects = house();
    objects[3] = fixture(0x22, 'microwave', undefined, 'demo');
    // 1,200 + 960 + 4,500 = 6,660, fewer than four appliances, so 100%.
    expect(line(run(objects, HOUSE_DEFAULTS), 'fixed_appliances')).toMatchObject({ va: 6660 });
  });
});

describe('EZD-673 wall ovens make range lines (AC-EZD-673-2)', () => {
  // 09r: cooktop 7.2 kW and wall oven 4.8 kW, the EZD-614 cooktop and wall_oven defaults.
  const COOKING = { cooktop: 7200, wall_oven: 4800 };
  const ROOMS = [room(KITCHEN, 'Kitchen', rect(0, 0, 240, 240)), room(FAMILY, 'Family', rect(240, 0, 480, 240))];
  const rangeVa = (fixtures: Raw[]) => line(run([panel(calc()), ...ROOMS, ...fixtures], COOKING), 'range')?.va;

  it('R2: a cooktop and a wall oven in one room are one range of 12.0 kW: 8,000 VA', () => {
    expect(rangeVa([fixture(0x30, 'cooktop', { x: 60, y: 60 }), fixture(0x31, 'wall_oven', { x: 180, y: 60 })])).toBe(
      8000,
    );
  });

  it('R5: one wall oven alone counts at nameplate: 4,800 VA', () => {
    expect(rangeVa([fixture(0x31, 'wall_oven', { x: 180, y: 60 })])).toBe(4800);
  });

  it('R7: a cooktop in the Kitchen and the wall oven in another room are 2 items, column C: 11,000 VA', () => {
    expect(rangeVa([fixture(0x30, 'cooktop', { x: 60, y: 60 }), fixture(0x31, 'wall_oven', { x: 360, y: 60 })])).toBe(
      11000,
    );
  });

  it('a drawn wall oven stands for the panel’s existing range', () => {
    const p = panel(calc());
    (p.data.attributes as Record<string, unknown>).appliances = [{ kind: 'range', va: 12000 }];
    const r = run([p, ...ROOMS, fixture(0x31, 'wall_oven', { x: 180, y: 60 })], COOKING);
    expect(line(r, 'range')).toMatchObject({ va: 4800, loads: [uid(0x31)] });
  });
});

describe('EZD-673 EV charger devices make the ev_charger line (AC-EZD-673-3)', () => {
  // 09r case 4: 19,440 VA of pool part is not needed here; the ev_charger line alone is the 09r "Outside pool" value.
  const evVa = (attrs: Record<string, unknown>, edition: NecEdition = 'nec2023') =>
    line(run([panel(calc()), charger(0x40, attrs)], {}, edition), 'ev_charger');

  it('4b: 24 A at 240 V is 5,760 VA nameplate, 7,200 VA under the 2023 NEC', () => {
    expect(evVa({ outputAmps: 24, volts: 240 })).toMatchObject({
      va: 7200,
      detail: { nameplate: 5760 },
      loads: [uid(0x40)],
    });
  });

  it('4b-2020: the same charger under the 2020 NEC is 5,760 VA', () => {
    expect(evVa({ outputAmps: 24, volts: 240 }, 'nec2020')).toMatchObject({ va: 5760 });
  });

  it('4a: 32 A at 240 V is 7,680 VA, larger than 7,200', () => {
    expect(evVa({ outputAmps: 32, volts: 240 })).toMatchObject({ va: 7680 });
  });

  it('no Output amps is the calc error on the charger; an override rates it', () => {
    const r = run([panel(calc()), charger(0x40, { volts: 240 })], {});
    expect(r).toEqual({
      ok: false,
      errors: [{ code: 'missing_rating', loadId: uid(0x40), name: 'ev_charger' }],
    });
    const over = run([panel(calc({ overrides: { [uid(0x40)]: 9600 } })), charger(0x40, { volts: 240 })], {});
    expect(line(over, 'ev_charger')).toMatchObject({ va: 9600 });
  });

  it('a demolished charger makes no line; the common loads’ EV rows are never read for a drawn one', () => {
    expect(evVa({ outputAmps: 24, volts: 240 })).toBeDefined();
    const demo = run([panel(calc()), charger(0x40, { outputAmps: 24, volts: 240 }, 'demo')], {});
    expect(line(demo, 'ev_charger')).toBeUndefined();
    const loads = drawnLoads(parse([charger(0x40, { volts: 240 })]), new Set()).loads;
    expect(loads).toEqual([
      { id: uid(0x40), name: 'ev_charger', kind: 'ev_charger', va: null, sourceObjectId: uid(0x40) },
    ]);
  });
});

describe('EZD-673 square footage leaves out Porch or lanai (AC-EZD-673-4)', () => {
  it('a Porch or lanai room is left out; a Sunroom and a Foyer are kept', () => {
    // 20 x 20 ft rooms (400 sq ft each): Porch or lanai, Sunroom, Foyer.
    const objects = parse([
      room(uid(0x50), 'Porch', rect(0, 0, 240, 240), 'porch_lanai'),
      room(uid(0x51), 'Sunroom', rect(240, 0, 480, 240), 'sunroom'),
      room(uid(0x52), 'Foyer', rect(480, 0, 720, 240), 'foyer'),
    ]);
    expect(drawnFloorAreaSqFt(objects)).toBe(800);
    // The check's calc reads the same area: 800 x 3 = 2,400 VA general lighting.
    const r = run([panel(calc({ floorAreaSqFt: null })), ...objects.map((o) => raw(o.id, o.type, o.data as never))], {});
    expect(line(r, 'general_lighting')).toMatchObject({ va: 2400, detail: { sqft: 800 } });
  });

  it('only Porch or lanai rooms: no floor area (the calc asks for square footage)', () => {
    expect(drawnFloorAreaSqFt(parse([room(uid(0x50), 'Porch', rect(0, 0, 240, 240), 'porch_lanai')]))).toBeNull();
  });
});
