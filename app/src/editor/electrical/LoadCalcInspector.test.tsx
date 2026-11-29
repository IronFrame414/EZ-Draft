// EZD-608 (AC-EZD-608-1 "Loading past the threshold turns the bar amber", AC-EZD-608-2 "above 100% red"; S06 Load calc
// line rows, Service bar, Code info note; vault/build/assumptions/EZD-608.md Settled rows). The inspector rendered in
// the real office catalog, English. The house is the 09a worked example; the expected text is board S06Electrical's
// "Panel load calc" block ("200A OK", "NEC 2023 · Art. 220 standard method", "2,450 sf × 3", "2 × 1,500",
// "3k @100% + 35%", "8,160 × 75%", "Range 12 kW", "T220.55 col C", "35,868 VA", "149.5 A", "75% of 200A service",
// "50.5 A spare", the code info note) and the Settled pill wording ("{s}A · {x}%", "{s}A over").
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import type { ApplianceDefaultsSource } from '../../lib/appliance-ratings/defaults-source';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import type { ToolBase } from './DeviceTools';
import { LoadCalcInspector } from './LoadCalcInspector';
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

function house(over: Record<string, unknown> = {}, serviceSize = 200) {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, v]) => v.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.serviceSize = serviceSize;
  attrs.loadCalc = {
    method: 'standard',
    floorAreaSqFt: 2450,
    smallApplianceCircuits: 2,
    laundryCircuits: 1,
    loads: LOADS,
    overrides: {},
    ...over,
  };
  objects.set(PANEL_A, panel);
  return objects;
}

const noDefaults: ApplianceDefaultsSource = {
  get: () => ({}),
  subscribe: () => () => {},
  load: async () => ({}),
  set: () => {},
};

function render(
  objects: Map<string, ObjectValue>,
  threshold: number | null,
  mode: 'view' | 'edit' | 'paused' = 'view',
): string {
  const store = createModelStore({ objects });
  const values = { load_warning_threshold: threshold };
  const projectDefaults = { get: () => values as never, subscribe: () => () => {} };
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
      <LoadCalcInspector
        store={store}
        projectDefaults={projectDefaults}
        defaultsSource={noDefaults}
        edit={edit}
      />
    </MessagesProvider>,
  );
}

const one = (html: string, testId: string) => {
  const els = elements(html, testId);
  expect(els, testId).toHaveLength(1);
  return els[0]!;
};
const text = (html: string, testId: string) => textOf(one(html, testId).inner);
const level = (html: string, testId: string) => attr(one(html, testId).attrs, 'data-level');

describe('EZD-608 load calc inspector, the board house', () => {
  const html = render(house(), null);

  it('shows the title, the method line and the "200A OK" pill', () => {
    expect(html).toContain('Panel load calc');
    expect(text(html, 'load-calc-method')).toBe('NEC 2023 · Art. 220 standard method');
    expect(text(html, 'load-calc-pill')).toBe('200A OK');
    expect(level(html, 'load-calc-pill')).toBe('ok');
  });

  it('prints every line with its basis and VA as the board does', () => {
    const lines = elements(html, 'load-calc-line').map((l) => [
      attr(l.attrs, 'data-line'),
      textOf(l.inner),
    ]);
    expect(lines).toEqual([
      ['general_lighting', 'General lighting2,450 sf × 37,350'],
      ['small_appliance', 'Small appliance2 × 1,5003,000'],
      ['laundry', 'Laundry1,500'],
      ['demand', 'Demand3k @100% + 35%6,098'],
      ['fixed_appliances', 'Fixed appl.8,160 × 75%6,120'],
      ['dryer', 'Dryer220.545,000'],
      ['range', 'Range 12 kWT220.55 col C8,000'],
      ['heating_cooling', 'HVAC, larger of220.609,600'],
      ['largest_motor', 'Largest motor 25%1,050'],
    ]);
    expect(elements(html, 'load-calc-overridden')).toHaveLength(0);
  });

  it('shows the total, the amps at 240 V and the service bar with spare amps', () => {
    expect(text(html, 'load-calc-total')).toBe('35,868 VA');
    expect(text(html, 'load-calc-amps')).toBe('149.5 A');
    expect(text(html, 'load-calc-percent')).toBe('75% of 200A service');
    expect(text(html, 'load-calc-spare')).toBe('50.5 A spare');
    expect(attr(one(html, 'load-calc-bar').attrs, 'style')).toBe('width:75%');
  });

  it('Settled: with the threshold Not set, green and "Set in Defaults" under the bar', () => {
    expect(level(html, 'load-calc-bar')).toBe('ok');
    expect(text(html, 'load-calc-set-in-defaults')).toBe('Set in Defaults');
  });

  it('shows the code info note (board text)', () => {
    expect(text(html, 'load-calc-code-note')).toBe(
      'Permits applied after Dec 31, 2026 use FBC 9th ed. Load calc only; no structural calcs.',
    );
  });
});

describe('EZD-608 service bar and pill colours', () => {
  it('green below the threshold (75% against 80%), no "Set in Defaults"', () => {
    const html = render(house(), 80);
    expect(level(html, 'load-calc-bar')).toBe('ok');
    expect(level(html, 'load-calc-pill')).toBe('ok');
    expect(text(html, 'load-calc-pill')).toBe('200A OK');
    expect(elements(html, 'load-calc-set-in-defaults')).toHaveLength(0);
  });

  it('AC-EZD-608-1: loading at or past the threshold turns the bar amber, the pill "200A · 75%"', () => {
    for (const threshold of [75, 70]) {
      const html = render(house(), threshold);
      expect(level(html, 'load-calc-bar')).toBe('amber');
      expect(level(html, 'load-calc-pill')).toBe('amber');
      expect(text(html, 'load-calc-pill')).toBe('200A · 75%');
    }
    // A load added past the threshold: a 9,600 VA second heat strip makes heating 19,200 VA, so the HVAC line goes from
    // 9,600 to 19,200; 35,868 + 9,600 = 45,468 VA, / 240 = 189.45 A, half up 189.5 A, 95% of 200 A.
    const loads = [...LOADS, { id: 'heat2', name: 'Heat strips 2', kind: 'heating', va: 9600 }];
    const html = render(house({ loads }), 90);
    expect(text(html, 'load-calc-amps')).toBe('189.5 A');
    expect(text(html, 'load-calc-percent')).toBe('95% of 200A service');
    expect(level(html, 'load-calc-bar')).toBe('amber');
    expect(text(html, 'load-calc-spare')).toBe('10.5 A spare');
  });

  it('AC-EZD-608-2: above 100% of service red, the pill "125A over", the amps over', () => {
    // 149.5 A on a 125 A service: 119.6%, shown 120%; 24.5 A over; the bar is full.
    for (const threshold of [80, null]) {
      const html = render(house({}, 125), threshold);
      expect(level(html, 'load-calc-bar')).toBe('red');
      expect(level(html, 'load-calc-pill')).toBe('red');
      expect(text(html, 'load-calc-pill')).toBe('125A over');
      expect(text(html, 'load-calc-percent')).toBe('120% of 125A service');
      expect(text(html, 'load-calc-spare')).toBe('24.5 A over');
      expect(attr(one(html, 'load-calc-bar').attrs, 'style')).toBe('width:100%');
    }
  });
});

describe('EZD-608 overrides, errors and Edit model', () => {
  it('an overridden rating marks its line "overridden" and changes the line', () => {
    // Dishwasher 1,700: fixed appliances 8,660 x 75% = 6,495.
    const html = render(house({ overrides: { dw: 1700 } }), null);
    const fixed = elements(html, 'load-calc-line').find(
      (l) => attr(l.attrs, 'data-line') === 'fixed_appliances',
    )!;
    expect(textOf(fixed.inner)).toBe('Fixed appl.8,660 × 75%overridden6,495');
    expect(elements(html, 'load-calc-overridden')).toHaveLength(1);
  });

  it('a missing input shows the error naming it, and no total', () => {
    const html = render(house({ floorAreaSqFt: null }), null);
    expect(attr(one(html, 'load-calc-inspector').attrs, 'data-state')).toBe('error');
    expect(text(html, 'load-calc-error')).toBe('Missing input: square footage. Draw the rooms.');
    expect(elements(html, 'load-calc-total')).toHaveLength(0);
    const loads = LOADS.map((l) => (l.id === 'dry' ? { ...l, va: null } : l));
    expect(text(render(house({ loads }), null), 'load-calc-error')).toBe(
      'Missing input: Dryer rating',
    );
  });

  it('lines with loads or counts open (buttons) for every viewer; the others do not', () => {
    for (const mode of ['view', 'edit', 'paused'] as const) {
      const html = render(house(), null, mode);
      const openers = elements(html, 'load-calc-line')
        .filter((l) => l.inner.includes('aria-expanded'))
        .map((l) => attr(l.attrs, 'data-line'));
      expect(openers).toEqual([
        'small_appliance',
        'laundry',
        'fixed_appliances',
        'dryer',
        'range',
        'heating_cooling',
        'largest_motor',
      ]);
      // Closed at first: no rating inputs shown.
      expect(elements(html, 'load-calc-rating')).toHaveLength(0);
    }
  });

  it('no panel: the note to add one and the code note', () => {
    const objects = new Map(
      [...electricalObjects()].filter(([, v]) => v.type !== 'panel' && v.type !== 'circuit'),
    );
    const html = render(objects, null);
    expect(text(html, 'load-calc-no-panel')).toBe('No panel yet.');
    expect(elements(html, 'load-calc-code-note')).toHaveLength(1);
  });
});
