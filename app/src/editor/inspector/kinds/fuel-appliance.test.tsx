// EZD-655 (phase-57 EZD-655 "Inspector: width, depth, fuel, and under Code: input (Btu/h), condensing, outdoor,
// generator kW and transfer (manual, automatic), and a vent terminal placed as a point on an exterior wall"; wording:
// vault/build/assumptions/EZD-655.md Settled row "Wording for Josh to confirm"; fuels: EZD-644 Settled "hvac fuel
// values"). Markup as floor-drain.test.tsx.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { fuelApplianceChange, positiveNumber } from './FuelAppliancePanel';

const APPLIANCE = uid(655);
type Attrs = Record<string, unknown>;

function objects(kind: string, attrs: Attrs = {}): Map<string, ObjectValue> {
  const m = baseObjects() as Map<string, ObjectValue>;
  m.set(APPLIANCE, {
    type: 'hvac',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind, width: 22, depth: 30, ...attrs },
    },
  });
  return m;
}

function render(objs: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects: objs });
  const ui = { ids: [APPLIANCE], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  );
}
const has = (html: string, testId: string) => elements(html, testId).length === 1;

describe('EZD-655 fuel-burning appliance inspector', () => {
  it('a gas furnace shows its name, width, depth and fuel, and under Code input, condensing, outdoor and vent terminal', () => {
    const html = render(objects('gas_furnace'));
    expect(html).toContain('data-inspector-kind="fuel_appliance"');
    expect(textOf(elements(html, 'inspector-title')[0]!.inner)).toBe('Gas furnace');
    for (const id of [
      'fuel-width',
      'fuel-depth',
      'fuel-fuel',
      'fuel-input',
      'fuel-condensing',
      'fuel-outdoor',
      'fuel-vent-place',
    ])
      expect(has(html, id), id).toBe(true);
    expect(has(html, 'fuel-kw')).toBe(false);
    expect(has(html, 'fuel-transfer')).toBe(false);
    const code = textOf(elements(html, 'fuel-code')[0]!.inner);
    for (const w of [
      'Code',
      'Input (Btu/h)',
      'Condensing',
      'Outdoor',
      'Vent terminal',
      'Not placed',
    ])
      expect(code, w).toContain(w);
    // A gas kind takes natural gas or LP only.
    const fuel = elements(html, 'fuel-fuel')[0]!.inner;
    expect(fuel).toContain('Natural gas');
    expect(fuel).toContain('LP gas');
    expect(fuel).not.toContain('Oil');
  });

  it('a standby generator shows Generator kW and Transfer (Manual, Automatic), and no vent terminal', () => {
    const html = render(objects('generator', { kw: 22, transfer: 'automatic', fuel: 'lp' }));
    expect(textOf(elements(html, 'inspector-title')[0]!.inner)).toBe('Standby generator');
    expect(html).toMatch(/data-testid="fuel-kw"[^>]*value="22"/);
    const transfer = elements(html, 'fuel-transfer')[0]!.inner;
    expect(transfer).toContain('Manual');
    expect(transfer).toContain('<option value="automatic" selected="">Automatic</option>');
    expect(has(html, 'fuel-vent-place')).toBe(false);
    expect(has(html, 'fuel-condensing')).toBe(false);
  });

  it('a placed vent terminal reads On an exterior wall, with Remove', () => {
    const html = render(
      objects('boiler', { ventTerminal: { point: { x: 0, y: 60 }, hostWallId: uid(1) } }),
    );
    expect(textOf(elements(html, 'fuel-vent-state')[0]!.inner)).toBe('On an exterior wall');
    expect(has(html, 'fuel-vent-remove')).toBe(true);
  });

  it('an air handler is not a fuel-burning appliance and keeps the old inspector', () => {
    expect(render(objects('air_handler'))).not.toContain('data-inspector-kind="fuel_appliance"');
  });

  it('an edit is one change that keeps the rest; a fuel the kind does not take is refused', () => {
    const objs = objects('gas_furnace');
    const c = fuelApplianceChange(objs, APPLIANCE, {
      inputBtuh: 60000,
      condensing: true,
      fuel: 'natural_gas',
    });
    expect(c!.value!.data.attributes).toEqual({
      kind: 'gas_furnace',
      width: 22,
      depth: 30,
      inputBtuh: 60000,
      condensing: true,
      fuel: 'natural_gas',
    });
    expect(fuelApplianceChange(objs, APPLIANCE, { fuel: 'oil' })).toBeNull();
    expect(fuelApplianceChange(objs, APPLIANCE, { width: 22 })).toBeNull();
  });

  it('reads a typed number above 0, with commas; empty is Not set', () => {
    expect(positiveNumber('40,000')).toEqual({ ok: true, value: 40000 });
    expect(positiveNumber(' ')).toEqual({ ok: true, value: null });
    expect(positiveNumber('0').ok).toBe(false);
    expect(positiveNumber('-5').ok).toBe(false);
    expect(positiveNumber('abc').ok).toBe(false);
  });
});

// EZD-656 (G-013, G-067; vault/build/assumptions/EZD-656.md): Direct-vent under the appliance's own Code, on the kinds
// with a vent terminal, in the Code field's words; no second Code section below the panel.
describe('EZD-656 Direct-vent in the fuel-burning appliance inspector', () => {
  it('a gas furnace shows Direct-vent under its Code, and only one Code section', () => {
    const html = render(objects('gas_furnace', { directVent: true }));
    expect(has(html, 'fuel-direct-vent')).toBe(true);
    expect(textOf(elements(html, 'fuel-code')[0]!.inner)).toContain('Direct-vent');
    expect(elements(html, 'fuel-direct-vent')[0]!.inner).toContain('<option value="yes" selected="">Yes</option>');
    expect(has(html, 'inspector-code')).toBe(false);
  });

  it('the unvented gas heater and the generator have no Direct-vent', () => {
    expect(has(render(objects('unvented_gas_heater')), 'fuel-direct-vent')).toBe(false);
    expect(has(render(objects('generator')), 'fuel-direct-vent')).toBe(false);
  });

  it('setting it is one change to the appliance\'s directVent', () => {
    const c = fuelApplianceChange(objects('gas_furnace'), APPLIANCE, { directVent: true });
    expect(c!.value!.data.attributes).toEqual({ kind: 'gas_furnace', width: 22, depth: 30, directVent: true });
  });
});
