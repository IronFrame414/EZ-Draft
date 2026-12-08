// EZD-673 (AC-EZD-673-1 to -4; Q-0791; 09a "Load calculation: worked example"; 09r Table 220.55 rows R2, R5, R7 and
// case 4 rows 4a, 4b, 4b-2020; vault/build/assumptions/EZD-673.md Settled "EV charger line value" and "Typed loads[]
// entries beside drawn objects"): the load calc the inspector and E2.0 read (existing-panel.ts panelLoadCalc) takes a
// microwave and a wall oven drawn as fixtures and an EV charger drawn as a device, and the Square footage prefill leaves
// out a Porch or lanai. Every expected number is the spec's own. The code check's copy reads the same objects the same
// way (the parity case at the end).
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { panelCalcForCheck } from '@ezdraft/geometry/code-check/rules/nec-100-230-4';
import type { NecEdition } from '@ezdraft/geometry/electrical';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import type { ApplianceDefaultsSource } from '../../lib/appliance-ratings/defaults-source';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { F1, roomValue, uid } from '../tools/test-utils/fixtures';
import { panelLoadCalc, roomsAreaSqFt } from './existing-panel';
import { LoadCalcInspector } from './LoadCalcInspector';
import { loadCalcView } from './load-calc-view';
import { electricalObjects, PANEL_A } from './test-fixture';

const v = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});
const fixture = (kind: string, at: Point = { x: 50, y: 50 }, status = 'new') =>
  v('fixture', {
    geometry: { center: at, axis: { x: 1, y: 0 } },
    status,
    level: F1,
    attributes: { kind, width: 24, depth: 24 },
  });
const charger = (attrs: Record<string, unknown>, status = 'new') =>
  v('device', {
    geometry: { point: { x: 100, y: 0 } },
    status,
    level: F1,
    attributes: { kind: 'ev_charger', ...attrs },
  });

/**
 * The board model (test-fixture.ts: Kitchen (0,0)-(141.5,168) and Family room (141.5,0)-(341.5,168)) with the panel's
 * load calc set and the objects given; rooms kept unless `rooms` is false.
 */
function model(
  calc: Record<string, unknown>,
  extra: [string, ObjectValue][] = [],
  rooms = true,
): Map<string, ObjectValue> {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, o]) => rooms || o.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  (panel.data as { attributes: Record<string, unknown> }).attributes.loadCalc = {
    method: 'standard',
    floorAreaSqFt: 2450,
    smallApplianceCircuits: 2,
    laundryCircuits: 1,
    loads: [],
    overrides: {},
    ...calc,
  };
  objects.set(PANEL_A, panel);
  for (const [id, o] of extra) objects.set(id, o);
  return objects;
}
const lineOf = (r: ReturnType<typeof panelLoadCalc>, key: string) =>
  r !== null && r.ok ? r.lines.find((l) => l.key === key) : undefined;

// 09a: heat strips 9,600 and the A/C 4,200 (a motor) stay typed loads.
const HVAC = [
  { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
];
// 09a ratings as the company defaults (EZD-614); the microwave at its 1,500 VA.
const HOUSE_DEFAULTS = {
  dishwasher: 1200,
  disposal: 960,
  microwave: 1500,
  water_heater: 4500,
  dryer: 5000,
  range: 12000,
};
const MW = uid(0x9a0);
const house = (extra: [string, ObjectValue][] = []) =>
  model({ loads: HVAC }, [
    [uid(0x9a1), fixture('dishwasher')],
    [uid(0x9a2), fixture('disposal')],
    [MW, fixture('microwave')],
    [uid(0x9a3), fixture('water_heater')],
    [uid(0x9a4), fixture('dryer')],
    [uid(0x9a5), fixture('range')],
    ...extra,
  ]);

describe('AC-EZD-673-1 a microwave fixture in the 09a worked example', () => {
  it('gives the 6,120 VA fixed-appliance line, 35,868 VA and 149.5 A', () => {
    const r = panelLoadCalc(house(), PANEL_A, HOUSE_DEFAULTS);
    expect(r).toMatchObject({ ok: true, totalVa: 35868, amps: 149.5 });
    expect(lineOf(r, 'fixed_appliances')).toMatchObject({
      va: 6120,
      detail: { sum: 8160, count: 4, percent: 75 },
    });
    // The line carries the microwave's own object id.
    expect(lineOf(r, 'fixed_appliances')?.loads).toContain(MW);
  });

  it('the inspector names the drawn microwave "Microwave"', () => {
    const view = loadCalcView(house(), HOUSE_DEFAULTS, null);
    if (view.state !== 'done') throw new Error(view.state);
    const row = view.lines.find((l) => l.key === 'fixed_appliances')!.loads.find((l) => l.id === MW);
    expect(row?.name).toEqual({ key: 'office.electrical.load_calc.load.microwave' });
    expect(catalogFor('office', 'en')['office.electrical.load_calc.load.microwave']).toBe('Microwave');
  });

  it('a typed microwave beside a drawn one stays as typed: both count (Settled "Typed loads[] entries")', () => {
    const typed = { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 };
    const objects = house();
    const panel = objects.get(PANEL_A)!;
    const calc = (panel.data as { attributes: { loadCalc: { loads: unknown[] } } }).attributes.loadCalc;
    calc.loads = [...calc.loads, typed];
    // 8,160 + 1,500 = 9,660 x 75% = 7,245.
    expect(lineOf(panelLoadCalc(objects, PANEL_A, HOUSE_DEFAULTS), 'fixed_appliances')).toMatchObject({
      va: 7245,
    });
  });
});

describe('AC-EZD-673-2 wall oven fixtures give the 09r range rows', () => {
  // 09r: cooktop 7.2 kW and wall oven 4.8 kW, the EZD-614 cooktop and wall_oven defaults.
  const COOKING = { cooktop: 7200, wall_oven: 4800 };
  const IN_KITCHEN: Point = { x: 50, y: 50 };
  const ALSO_KITCHEN: Point = { x: 110, y: 50 };
  const IN_FAMILY: Point = { x: 250, y: 50 };
  const range = (fixtures: [string, ObjectValue][]) =>
    lineOf(panelLoadCalc(model({}, fixtures), PANEL_A, COOKING), 'range');

  it('R2: a 7.2 kW cooktop and a 4.8 kW wall oven in one room give one 8,000 VA range line', () => {
    const r = range([
      [uid(0x9b0), fixture('cooktop', IN_KITCHEN)],
      [uid(0x9b1), fixture('wall_oven', ALSO_KITCHEN)],
    ]);
    expect(r).toMatchObject({ va: 8000, detail: { count: 1, column: 'C' } });
    expect(r?.loads).toEqual([uid(0x9b0), uid(0x9b1)]);
  });

  it('R5: one 4.8 kW wall oven alone gives 4,800 VA', () => {
    expect(range([[uid(0x9b1), fixture('wall_oven', ALSO_KITCHEN)]])).toMatchObject({ va: 4800 });
  });

  it('R7: a 7.2 kW cooktop in the Kitchen and the wall oven in another room give 11,000 VA', () => {
    expect(
      range([
        [uid(0x9b0), fixture('cooktop', IN_KITCHEN)],
        [uid(0x9b1), fixture('wall_oven', IN_FAMILY)],
      ]),
    ).toMatchObject({ va: 11000, detail: { count: 2 } });
  });
});

describe('AC-EZD-673-3 an EV charger device gives the ev_charger line', () => {
  const EV = uid(0x9c0);
  const ev = (attrs: Record<string, unknown>, edition?: NecEdition) =>
    panelLoadCalc(model({}, [[EV, charger(attrs)]]), PANEL_A, {}, undefined, edition);

  it('24 A at 240 V: 7,200 VA at NEC 2023 (09r 4b)', () => {
    expect(lineOf(ev({ outputAmps: 24, volts: 240 }, 'nec2023'), 'ev_charger')).toMatchObject({
      va: 7200,
      loads: [EV],
    });
  });

  it('24 A at 240 V: 5,760 VA at NEC 2020 (09r 4b-2020)', () => {
    expect(lineOf(ev({ outputAmps: 24, volts: 240 }, 'nec2020'), 'ev_charger')).toMatchObject({
      va: 5760,
    });
  });

  it('32 A at 240 V: 7,680 VA (09r 4a)', () => {
    expect(lineOf(ev({ outputAmps: 32, volts: 240 }), 'ev_charger')).toMatchObject({ va: 7680 });
  });

  it('a typed load with the charger as its sourceObjectId replaces it; a demolished charger makes no line', () => {
    const typed = { id: 'ev', name: 'EV', kind: 'ev_charger', va: 9600, sourceObjectId: EV };
    const r = panelLoadCalc(
      model({ loads: [typed] }, [[EV, charger({ outputAmps: 24, volts: 240 })]]),
      PANEL_A,
      {},
    );
    expect(lineOf(r, 'ev_charger')).toMatchObject({ va: 9600, loads: ['ev'] });
    const demo = panelLoadCalc(
      model({}, [[EV, charger({ outputAmps: 24, volts: 240 }, 'demo')]]),
      PANEL_A,
      {},
    );
    expect(lineOf(demo, 'ev_charger')).toBeUndefined();
  });

  const noDefaults: ApplianceDefaultsSource = {
    get: () => ({}),
    rows: () => [],
    subscribe: () => () => {},
    load: async () => ({}),
    set: () => {},
  };
  const errors = (objects: Map<string, ObjectValue>) => {
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <LoadCalcInspector
          store={createModelStore({ objects })}
          projectDefaults={{ get: () => ({}) as never, subscribe: () => () => {} }}
          defaultsSource={noDefaults}
        />
      </MessagesProvider>,
    );
    return elements(html, 'load-calc-error').map((e) => textOf(e.inner));
  };

  it('with no Output amps the calc error names Output amps; with no Volts it names Volts', () => {
    expect(errors(model({}, [[EV, charger({ volts: 240 })]]))).toEqual([
      'Missing input: EV charger Output amps',
    ]);
    expect(errors(model({}, [[EV, charger({ outputAmps: 24 })]]))).toEqual([
      'Missing input: EV charger Volts',
    ]);
  });
});

describe('AC-EZD-673-4 the Square footage prefill', () => {
  // Three 20 x 20 ft rooms (240 in. square, 400 sq ft each).
  const sq = (x: number): Point[] => [
    { x, y: 0 },
    { x: x + 240, y: 0 },
    { x: x + 240, y: 240 },
    { x, y: 240 },
  ];
  const typed = (boundary: Point[], name: string, roomType: string): ObjectValue => {
    const r = roomValue(boundary, name, null);
    (r.data as { attributes: Record<string, unknown> }).attributes.roomType = roomType;
    return r;
  };
  const rooms = new Map<string, ObjectValue>([
    [uid(0x9d0), typed(sq(0), 'Porch', 'porch_lanai')],
    [uid(0x9d1), typed(sq(240), 'Sunroom', 'sunroom')],
    [uid(0x9d2), typed(sq(480), 'Foyer', 'foyer')],
  ]);

  it("leaves out the Porch or lanai room's area and keeps the Sunroom's and the Foyer's", () => {
    expect(roomsAreaSqFt(rooms)).toBe(800);
  });

  it('the calc reads it: 800 sq ft x 3 VA general lighting', () => {
    const objects = model({ floorAreaSqFt: null }, [...rooms], false);
    expect(lineOf(panelLoadCalc(objects, PANEL_A, {}), 'general_lighting')).toMatchObject({
      va: 2400,
      detail: { sqft: 800 },
    });
  });
});

describe('EZD-673 the code check reads the new kinds as the inspector does', () => {
  const parsed = (objects: Map<string, ObjectValue>): ModelObject[] =>
    [...objects].flatMap(([id, o]) => {
      const r = parseStoredObject({ id, type: o.type, schema_version: o.schemaVersion, data: o.data });
      return r.ok ? [r.object] : [];
    });

  it('the 09a house with a microwave, a wall oven room pair and an EV charger gives the same result', () => {
    const objects = house([
      [uid(0x9e0), fixture('wall_oven', { x: 110, y: 50 })],
      [uid(0x9e1), charger({ outputAmps: 32, volts: 240 })],
    ]);
    const defaults = { ...HOUSE_DEFAULTS, wall_oven: 4800 };
    const doc = { objects: parsed(objects) };
    const panel = doc.objects.find((o) => o.id === PANEL_A);
    if (panel?.type !== 'panel') throw new Error('no panel');
    expect(panelCalcForCheck(doc, panel, defaults, 'nec2023')).toEqual(
      panelLoadCalc(objects, PANEL_A, defaults, undefined, 'nec2023'),
    );
  });
});
