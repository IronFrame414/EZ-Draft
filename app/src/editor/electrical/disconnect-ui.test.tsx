// EZD-668 AC-EZD-668-1, -3 (phase-58 EZD-668 "A Disconnect item on the S06 device toolbar beside Panel (EZD-630
// style)", "Inspector in the S06 and S03d style (Q-0705, Q-0790): Serves ..., Lockable, height", "Paused in view only";
// vault/build/assumptions/EZD-668.md Settled wording "Device toolbar item Disconnect; inspector Serves, Lockable").
// Rendered in the real office catalog, English. The plan click of the Serves pick is in disconnect.test.ts and the e2e.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { createModelStore } from '../model/model-store';
import { mechanicalChoice, placeFixture } from '../tools/fixture-tool';
import { baseObjects, F1, idSeq, uid } from '../tools/test-utils/fixtures';
import { DeviceToolbar } from './DeviceToolbar';
import { servesPick } from './serves-pick';
import { createElectricalToolbar, type ElectricalToolbar } from './toolbar-state';

const ID = uid(668);
// The condenser's id: the first id idSeq(800) gives.
const CONDENSER = uid(800);
const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  ).replace(/&#x27;/g, "'");

const toolbarHtml = (t: ElectricalToolbar, paused: boolean) =>
  wrap(<DeviceToolbar toolbar={t} paused={paused} />);

function objectsWith(attributes: Record<string, unknown>) {
  const objects = baseObjects();
  const condenser = placeFixture(
    mechanicalChoice('condenser'),
    { x: 60, y: -40 },
    {
      level: F1,
      objects: [],
      newId: idSeq(800),
      status: 'new',
    },
  )!;
  objects.set(condenser.id, condenser.value as ObjectValue);
  objects.set(ID, {
    type: 'device',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { geometry: { point: { x: 60, y: 0 } }, status: 'new', level: F1, attributes },
  } as ObjectValue);
  expect(condenser.id).toBe(CONDENSER);
  return { objects };
}

function inspectorHtml(objects: Map<string, ObjectValue>, canEdit = true): string {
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

afterEach(() => servesPick.set({ disconnect: null, available: false }));

describe('EZD-668 the Disconnect toolbar item', () => {
  it('reads Disconnect, right after Fan and before Panel', () => {
    const html = toolbarHtml(createElectricalToolbar(), false);
    expect(textOf(one(html, 'device-tool-disconnect').inner)).toBe('Disconnect');
    const fan = html.indexOf('data-testid="device-tool-fan"');
    const ds = html.indexOf('data-testid="device-tool-disconnect"');
    const panel = html.indexOf('data-testid="device-tool-panel"');
    expect(fan).toBeLessThan(ds);
    expect(ds).toBeLessThan(panel);
  });

  it('armed, it is pressed and offers no kind choice (one kind)', () => {
    const t = createElectricalToolbar();
    t.press('disconnect');
    const html = toolbarHtml(t, false);
    expect(attr(one(html, 'device-tool-disconnect').attrs, 'aria-pressed')).toBe('true');
    expect(elements(html, 'device-toolbar-choices')).toHaveLength(0);
  });

  it('AC-EZD-668-3: paused in view only, disabled with the note', () => {
    const t = createElectricalToolbar();
    t.press('disconnect');
    const html = toolbarHtml(t, true);
    const el = one(html, 'device-tool-disconnect');
    expect(attr(el.attrs, 'disabled')).not.toBeNull();
    expect(attr(el.attrs, 'aria-pressed')).toBe('false');
    expect(textOf(one(html, 'device-toolbar-paused').inner)).toBe(
      'Editing tools paused while view only',
    );
  });
});

describe('EZD-668 the disconnect inspector', () => {
  it('shows Serves naming the condenser, Lockable and the height, under the Disconnect title', () => {
    const { objects } = objectsWith({
      kind: 'disconnect',
      servesObjectId: CONDENSER,
      lockable: true,
    });
    const html = inspectorHtml(objects);
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Disconnect');
    const section = textOf(one(html, 'device-disconnect').inner);
    expect(section).toContain('Serves');
    expect(section).toContain('Lockable');
    expect(textOf(one(html, 'device-disconnect-serves').inner)).toBe('Condenser');
    expect(html).toMatch(
      /data-testid="device-disconnect-lockable"[^>]*>.*<option value="yes" selected=""/s,
    );
    // Its height is the height note's (EZD-603).
    expect(elements(html, 'device-height')).toHaveLength(1);
    expect(elements(html, 'device-disconnect-clear')).toHaveLength(1);
  });

  it('serving nothing reads Nothing, Lockable Not set, and no Clear', () => {
    const { objects } = objectsWith({ kind: 'disconnect' });
    const html = inspectorHtml(objects);
    expect(textOf(one(html, 'device-disconnect-serves').inner)).toBe('Nothing');
    expect(html).toMatch(
      /data-testid="device-disconnect-lockable"[^>]*>.*<option value="not_set" selected=""/s,
    );
    expect(elements(html, 'device-disconnect-clear')).toHaveLength(0);
  });

  it('a dangling Serves id reads as serving nothing', () => {
    const { objects } = objectsWith({ kind: 'disconnect', servesObjectId: uid(999) });
    expect(textOf(one(inspectorHtml(objects), 'device-disconnect-serves').inner)).toBe('Nothing');
  });

  it('Choose is offered only while electrical mode can take the click, and reads Cancel while choosing', () => {
    const { objects } = objectsWith({ kind: 'disconnect' });
    expect(
      attr(one(inspectorHtml(objects), 'device-disconnect-choose').attrs, 'disabled'),
    ).not.toBeNull();
    servesPick.set({ available: true });
    const on = one(inspectorHtml(objects), 'device-disconnect-choose');
    expect(attr(on.attrs, 'disabled')).toBeNull();
    expect(textOf(on.inner)).toBe('Choose');
    servesPick.set({ disconnect: ID });
    const html = inspectorHtml(objects);
    expect(textOf(one(html, 'device-disconnect-choose').inner)).toBe('Cancel');
    expect(textOf(one(html, 'device-disconnect-hint').inner)).toBe(
      // EZD-671: the EV charger joins the pick.
      'Click an air handler, condenser, fixture or EV charger',
    );
  });

  it('without Edit model the fields are read only and there is no Choose', () => {
    const { objects } = objectsWith({ kind: 'disconnect', lockable: false });
    const html = inspectorHtml(objects, false);
    expect(attr(one(html, 'device-disconnect-lockable').attrs, 'disabled')).not.toBeNull();
    expect(elements(html, 'device-disconnect-choose')).toHaveLength(0);
  });

  it('a receptacle has no disconnect section', () => {
    const { objects } = objectsWith({ kind: 'receptacle_duplex' });
    expect(elements(inspectorHtml(objects), 'device-disconnect')).toHaveLength(0);
  });
});
