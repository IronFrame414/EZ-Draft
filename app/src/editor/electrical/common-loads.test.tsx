// EZD-640 (AC-EZD-640-2 "An added load appears in the load calc picker", AC-EZD-640-3 "An edited load's value is used by
// the next calculation"; Q-0181 "the load calculation picks from this list"; Q-0766; 09s Rules "Every load-calc line
// built from a seed row shows the not yet verified tag", "Refrigerator and clothes washer rows are for reference";
// assumptions EZD-640). The house is the 09a worked example (2,450 sq ft, 2 small-appliance and 1 laundry circuit, the
// 09a loads, 200 A service): 35,868 VA, with the fixed-appliance line 8,160 × 75% = 6,120 (board S06Electrical). Worked
// by hand from 09a (220.53: four or more fixed appliances at 75%): a picked dishwasher at 120 V × 10 A = 1,200 VA (09s
// row 7) makes 9,360 × 75% = 7,020 and the total 35,868 − 6,120 + 7,020 = 36,768 VA; edited to 12 A (1,440 VA) it makes
// 9,600 × 75% = 7,200 and 36,948 VA. A custom load at 240 V × 30 A = 7,200 VA is other load (220.14) at 100%.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf, attr } from '../../../test-harness/projects-markup';
import {
  createApplianceDefaults,
  type ApplianceDefaultsSource,
} from '../../lib/appliance-ratings/defaults-source';
import { defaultsVaMap, type ApplianceRating } from '../../lib/appliance-ratings/ratings';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { applyEditTo, makeEdit, type Change, type Objects } from '../model/patches';
import type { ToolBase } from './DeviceTools';
import { LoadCalcInspector } from './LoadCalcInspector';
import {
  addLoadChange,
  loadCalcView,
  removeLoadChange,
  storedLoadCalc,
  type LoadCalcView,
} from './load-calc-view';
import { createReceiverSlot } from './receiver-slot';
import { electricalObjects, PANEL_A } from './test-fixture';

const LOADS = [
  { id: 'dw', name: 'Dishwasher', kind: 'fixed_appliance', va: 1200 },
  { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
  { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
  { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
  { id: 'dry', name: 'Dryer', kind: 'dryer', va: 4000 },
  { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
  { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
  { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
];

function house(): Objects {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, v]) => v.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.serviceSize = 200;
  attrs.loadCalc = {
    method: 'standard',
    floorAreaSqFt: 2450,
    smallApplianceCircuits: 2,
    laundryCircuits: 1,
    loads: LOADS,
    overrides: {},
  };
  objects.set(PANEL_A, panel);
  return objects;
}

const apply = (objects: Objects, change: Change | null): Objects => {
  expect(change).not.toBeNull();
  return applyEditTo(objects, makeEdit(objects, [change!]), 'forward');
};

const done = (v: LoadCalcView) => {
  if (v.state !== 'done') throw new Error(`view ${v.state}`);
  return v;
};
const line = (v: LoadCalcView, key: string) => done(v).lines.find((l) => l.key === key)!;

// A company's list as Settings saves it: 09s row 7 (dishwasher), row 6 (refrigerator, reference only), row 14 (EV
// charger, 32 A), and a load the company added (Hot tub).
const DISHWASHER: ApplianceRating = {
  applianceType: 'dishwasher',
  name: 'Dishwasher',
  volts: 120,
  amps: 10,
};
const LIST: ApplianceRating[] = [
  DISHWASHER,
  { applianceType: 'refrigerator', name: 'Refrigerator (reference only)', volts: 120, amps: 6.5 },
  { applianceType: 'ev_charger_32', name: 'EV charger, 32 A', volts: 240, amps: 32 },
  { applianceType: 'custom_1', name: 'Hot tub', volts: 240, amps: 30 },
];

function sourceOf(rows: ApplianceRating[]): ApplianceDefaultsSource {
  const s = createApplianceDefaults(async () => new Response(JSON.stringify({ rows })));
  s.set(rows);
  return s;
}

function render(
  objects: Objects,
  source: ApplianceDefaultsSource,
  mode: 'view' | 'edit' | 'paused',
) {
  const store = createModelStore({ objects });
  let edit;
  if (mode !== 'view') {
    const slot = createReceiverSlot<ToolBase>();
    slot.setState({
      base: {
        store,
        chosenFloor: () => null,
        newStatus: () => 'new',
        newId: () => '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77',
        select: () => {},
        onMessage: () => {},
      },
    });
    edit = { slot, paused: mode === 'paused' };
  }
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <LoadCalcInspector store={store} defaultsSource={source} edit={edit} />
    </MessagesProvider>,
  );
}

const pickerOptions = (html: string) => {
  const picker = elements(html, 'load-calc-add-load');
  expect(picker).toHaveLength(1);
  return [...picker[0]!.inner.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(
    (m) => [m[1], m[2]],
  );
};

describe('EZD-640 the load calc picker', () => {
  it('AC-EZD-640-2: a load added in Settings appears in the picker; reference-only rows do not', () => {
    const html = render(house(), sourceOf(LIST), 'edit');
    expect(pickerOptions(html)).toEqual([
      ['', '+ Add load'],
      ['dishwasher', 'Dishwasher'],
      ['ev_charger_32', 'EV charger, 32 A'],
      ['custom_1', 'Hot tub'],
    ]);
  });

  it('the picker needs Edit model: none in view only or while paused', () => {
    expect(elements(render(house(), sourceOf(LIST), 'view'), 'load-calc-add-load')).toHaveLength(0);
    expect(elements(render(house(), sourceOf(LIST), 'paused'), 'load-calc-add-load')).toHaveLength(
      0,
    );
  });

  it('picking stores the type with no rating of its own, on the line of its calc kind', () => {
    let objects = apply(house(), addLoadChange(house(), PANEL_A, DISHWASHER));
    objects = apply(objects, addLoadChange(objects, PANEL_A, DISHWASHER));
    objects = apply(objects, addLoadChange(objects, PANEL_A, LIST[2]!));
    const added = storedLoadCalc(objects, PANEL_A).loads.slice(LOADS.length);
    expect(added).toEqual([
      {
        id: 'common:dishwasher:1',
        name: 'Dishwasher',
        kind: 'fixed_appliance',
        applianceType: 'dishwasher',
        va: null,
      },
      {
        id: 'common:dishwasher:2',
        name: 'Dishwasher',
        kind: 'fixed_appliance',
        applianceType: 'dishwasher',
        va: null,
      },
      {
        id: 'common:ev_charger_32:1',
        name: 'EV charger, 32 A',
        kind: 'ev_charger',
        applianceType: 'ev_charger_32',
        va: null,
      },
    ]);
    expect(addLoadChange(objects, PANEL_A, LIST[1]!)).toBeNull();
  });

  it('AC-EZD-640-3: an edited common load is used by the next calculation', () => {
    const objects = apply(house(), addLoadChange(house(), PANEL_A, DISHWASHER));
    const before = loadCalcView(objects, defaultsVaMap([DISHWASHER]), null);
    expect(line(before, 'fixed_appliances').va).toBe(7020);
    expect(done(before).totalVa).toBe(36768);
    const after = loadCalcView(objects, defaultsVaMap([{ ...DISHWASHER, amps: 12 }]), null);
    expect(line(after, 'fixed_appliances').va).toBe(7200);
    expect(done(after).totalVa).toBe(36948);
  });

  it('a custom load is other load at 100%', () => {
    const objects = apply(house(), addLoadChange(house(), PANEL_A, LIST[3]!));
    const v = loadCalcView(objects, defaultsVaMap(LIST), null);
    expect(line(v, 'other').va).toBe(7200);
    expect(done(v).totalVa).toBe(35868 + 7200);
  });

  it('09s: a line rated from a seed value is tagged not yet verified; an edited value is not', () => {
    const objects = apply(house(), addLoadChange(house(), PANEL_A, DISHWASHER));
    const seeded = loadCalcView(objects, { dishwasher: 1200 }, null);
    expect(line(seeded, 'fixed_appliances').unverified).toBe(true);
    expect(line(seeded, 'dryer').unverified).toBe(false);
    const edited = loadCalcView(objects, { dishwasher: 1440 }, null);
    expect(line(edited, 'fixed_appliances').unverified).toBe(false);

    const html = render(objects, sourceOf([DISHWASHER]), 'view');
    const tagged = elements(html, 'load-calc-line').filter((l) =>
      l.inner.includes('data-testid="load-calc-line-unverified"'),
    );
    expect(tagged.map((l) => attr(l.attrs, 'data-line'))).toEqual(['fixed_appliances']);
    expect(textOf(elements(html, 'load-calc-line-unverified')[0]!.inner)).toBe('not yet verified');
  });

  it('a picked load comes out again with its override', () => {
    let objects = apply(house(), addLoadChange(house(), PANEL_A, DISHWASHER));
    const calc = storedLoadCalc(objects, PANEL_A);
    const panel = structuredClone(objects.get(PANEL_A)!);
    (panel.data as { attributes: Record<string, unknown> }).attributes.loadCalc = {
      ...calc,
      overrides: { 'common:dishwasher:1': 1300 },
    };
    objects = new Map(objects).set(PANEL_A, panel);
    objects = apply(objects, removeLoadChange(objects, PANEL_A, 'common:dishwasher:1'));
    expect(storedLoadCalc(objects, PANEL_A).loads).toEqual(LOADS);
    expect(storedLoadCalc(objects, PANEL_A).overrides).toEqual({});
    const v = loadCalcView(objects, defaultsVaMap([DISHWASHER]), null);
    expect(done(v).totalVa).toBe(35868);
  });

  it('a picked load whose common load was deleted shows its missing rating and can be taken out there', () => {
    const objects = apply(house(), addLoadChange(house(), PANEL_A, LIST[3]!));
    // The company deleted "Hot tub": no default for its type, and no other load's value.
    const v = loadCalcView(objects, defaultsVaMap([DISHWASHER]), null);
    expect(v).toMatchObject({
      state: 'error',
      errors: [{ code: 'missing_rating', loadId: 'common:custom_1:1', name: 'Hot tub' }],
    });
    const html = render(objects, sourceOf([DISHWASHER]), 'edit');
    const errors = elements(html, 'load-calc-error');
    expect(errors).toHaveLength(1);
    expect(errors[0]!.inner).toContain('data-testid="load-calc-remove-load"');
    expect(errors[0]!.inner).toContain('aria-label="Remove Hot tub"');
    expect(
      elements(render(objects, sourceOf([DISHWASHER]), 'view'), 'load-calc-remove-load'),
    ).toHaveLength(0);
    const after = apply(objects, removeLoadChange(objects, PANEL_A, 'common:custom_1:1'));
    expect(done(loadCalcView(after, defaultsVaMap([DISHWASHER]), null)).totalVa).toBe(35868);
  });
});
