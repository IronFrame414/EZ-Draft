// EZD-671 AC-EZD-671-2 (phase-58 EZD-671 "An EV charger item on the S06 device toolbar"; "Connection (Hard-wired,
// Receptacle), Receptacle and In-use cover (shown for Receptacle only), Volts, Output amps, Load management, Holster
// height"; "Paused in view only"; vault/build/assumptions/EZD-671.md Settled wording "Device toolbar item EV charger;
// inspector Connection (Hard-wired, Receptacle), Receptacle (125 V 15 A, 125 V 20 A, 250 V 30 A, 250 V 50 A, Other),
// In-use cover, Volts (120 V, 240 V), Output amps, Load management (None, Energy management system, Adjustable
// setting), Holster height"). Rendered in the real office catalog, English.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { createModelStore } from '../model/model-store';
import { baseObjects, F1, uid } from '../tools/test-utils/fixtures';
import { DeviceToolbar } from './DeviceToolbar';
import { createElectricalToolbar, type ElectricalToolbar } from './toolbar-state';

const ID = uid(671);
const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  ).replace(/&#x27;/g, "'");

const toolbarHtml = (t: ElectricalToolbar, paused: boolean) =>
  wrap(<DeviceToolbar toolbar={t} paused={paused} />);

function inspectorHtml(attributes: Record<string, unknown>, canEdit = true): string {
  const objects = baseObjects();
  objects.set(ID, {
    type: 'device',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { geometry: { point: { x: 60, y: 0 } }, status: 'new', level: F1, attributes },
  } as ObjectValue);
  const store = createModelStore({ objects });
  const ui = { ids: [ID], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return wrap(
    <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />,
  );
}

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

const optionsOf = (html: string, testId: string) => {
  const m = new RegExp(`data-testid="${testId}"[^>]*>(.*?)</select>`, 's').exec(html);
  expect(m, testId).not.toBeNull();
  return [...m![1]!.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((o) => [
    o[1],
    o[2],
  ]);
};
const selected = (html: string, testId: string) =>
  new RegExp(`data-testid="${testId}"[^>]*>.*?<option value="([^"]*)" selected=""`, 's').exec(
    html,
  )?.[1];

describe('EZD-671 the EV charger toolbar item', () => {
  it('reads EV charger, after Fan and before Disconnect', () => {
    const html = toolbarHtml(createElectricalToolbar(), false);
    expect(textOf(one(html, 'device-tool-ev-charger').inner)).toBe('EV charger');
    const fan = html.indexOf('data-testid="device-tool-fan"');
    const ev = html.indexOf('data-testid="device-tool-ev-charger"');
    const ds = html.indexOf('data-testid="device-tool-disconnect"');
    expect(fan).toBeLessThan(ev);
    expect(ev).toBeLessThan(ds);
  });

  it('armed, it is pressed and offers no kind choice (one kind)', () => {
    const t = createElectricalToolbar();
    t.press('ev-charger');
    const html = toolbarHtml(t, false);
    expect(attr(one(html, 'device-tool-ev-charger').attrs, 'aria-pressed')).toBe('true');
    expect(elements(html, 'device-toolbar-choices')).toHaveLength(0);
  });

  it('AC-EZD-671-2: paused in view only, disabled with the note', () => {
    const t = createElectricalToolbar();
    t.press('ev-charger');
    const html = toolbarHtml(t, true);
    const el = one(html, 'device-tool-ev-charger');
    expect(attr(el.attrs, 'disabled')).not.toBeNull();
    expect(attr(el.attrs, 'aria-pressed')).toBe('false');
    expect(textOf(one(html, 'device-toolbar-paused').inner)).toBe(
      'Editing tools paused while view only',
    );
  });
});

describe('EZD-671 the EV charger inspector', () => {
  it('shows the settled fields and choices under the EV charger title, every one Not set at first', () => {
    const html = inspectorHtml({ kind: 'ev_charger' });
    expect(textOf(one(html, 'inspector-title').inner)).toBe('EV charger');
    const section = textOf(one(html, 'device-ev-charger').inner);
    for (const label of ['Connection', 'Volts', 'Output amps', 'Load management', 'Holster height'])
      expect(section).toContain(label);
    expect(optionsOf(html, 'device-ev-connection')).toEqual([
      ['not_set', 'Not set'],
      ['hardwired', 'Hard-wired'],
      ['receptacle', 'Receptacle'],
    ]);
    expect(optionsOf(html, 'device-ev-volts')).toEqual([
      ['not_set', 'Not set'],
      ['120', '120 V'],
      ['240', '240 V'],
    ]);
    expect(optionsOf(html, 'device-ev-loadManagement')).toEqual([
      ['not_set', 'Not set'],
      ['none', 'None'],
      ['ems', 'Energy management system'],
      ['adjustable_setting', 'Adjustable setting'],
    ]);
    for (const id of ['device-ev-connection', 'device-ev-volts', 'device-ev-loadManagement'])
      expect(selected(html, id), id).toBe('not_set');
    expect(attr(one(html, 'device-outputAmps').attrs, 'value')).toBe('');
    expect(attr(one(html, 'device-holsterHeight').attrs, 'value')).toBe('');
    // Its height is the height note's (EZD-603).
    expect(elements(html, 'device-height')).toHaveLength(1);
  });

  it('Receptacle and In-use cover show only when Connection is Receptacle', () => {
    for (const connection of [undefined, 'hardwired'] as const) {
      const html = inspectorHtml({
        kind: 'ev_charger',
        ...(connection === undefined ? {} : { connection }),
      });
      expect(elements(html, 'device-ev-receptacleRating'), connection).toHaveLength(0);
      expect(elements(html, 'device-ev-inUseCover'), connection).toHaveLength(0);
      expect(textOf(one(html, 'device-ev-charger').inner)).not.toContain('In-use cover');
    }
    const html = inspectorHtml({
      kind: 'ev_charger',
      connection: 'receptacle',
      receptacleRating: '125v_20a',
      inUseCover: true,
    });
    expect(selected(html, 'device-ev-connection')).toBe('receptacle');
    expect(optionsOf(html, 'device-ev-receptacleRating')).toEqual([
      ['not_set', 'Not set'],
      ['125v_15a', '125 V 15 A'],
      ['125v_20a', '125 V 20 A'],
      ['250v_30a', '250 V 30 A'],
      ['250v_50a', '250 V 50 A'],
      ['other', 'Other'],
    ]);
    expect(selected(html, 'device-ev-receptacleRating')).toBe('125v_20a');
    expect(textOf(one(html, 'device-ev-charger').inner)).toContain('In-use cover');
    expect(selected(html, 'device-ev-inUseCover')).toBe('yes');
  });

  it('shows the stored values', () => {
    const html = inspectorHtml({
      kind: 'ev_charger',
      connection: 'hardwired',
      volts: 240,
      outputAmps: 48,
      loadManagement: 'adjustable_setting',
      holsterHeight: 36,
    });
    expect(selected(html, 'device-ev-volts')).toBe('240');
    expect(selected(html, 'device-ev-loadManagement')).toBe('adjustable_setting');
    expect(attr(one(html, 'device-outputAmps').attrs, 'value')).toBe('48');
    expect(attr(one(html, 'device-holsterHeight').attrs, 'value')).toBe(`3' 0&quot;`); // HTML-escaped in the markup
  });

  it('without Edit model every field is read only', () => {
    const html = inspectorHtml({ kind: 'ev_charger', connection: 'receptacle' }, false);
    for (const id of [
      'device-ev-connection',
      'device-ev-receptacleRating',
      'device-ev-inUseCover',
      'device-ev-volts',
      'device-ev-loadManagement',
      'device-outputAmps',
      'device-holsterHeight',
    ])
      expect(attr(one(html, id).attrs, 'disabled'), id).not.toBeNull();
  });

  it('a receptacle and a disconnect have no EV charger section', () => {
    for (const kind of ['receptacle_duplex', 'disconnect'])
      expect(elements(inspectorHtml({ kind }), 'device-ev-charger'), kind).toHaveLength(0);
  });
});
