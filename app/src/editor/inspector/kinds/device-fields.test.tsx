// EZD-3065 AC-EZD-3065-1..4 (2.5D build spec "Input and editing > Inspector fields" Device row "Type, height to center,
// from wall start, circuit"; "Geometry and height rules > Walls" with audit decision row 1 "Keep inside-face"; audit
// decision "Devices (reversal 3)"; vault/build/assumptions/EZD-3065.md). The inspector markup through
// renderToStaticMarkup in the real office catalog, English; the edits through the model store and its undo.
// Expected values come from the acceptance criteria: offset 30 shows 2' 6", height 16 shows 16", typed 42 stores 42",
// typed 4' stores 48". The wall is one free 10' (120") wall with no walls joined to it, so its inside length is its
// length, 120" (walls/frame.ts wallInsideLength: a free end leaves the face at the wall's endpoint). A room with no
// wall around it has a flat ceiling at 96" (ceiling/record.ts, EZD-501 "default flat at wall height", 96" with no
// wall). Heights to center show in inches (16", 96"), as the AC writes them; From wall start in feet and inches.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../../test-harness/projects-markup';
import { MessagesProvider } from '../../../lib/messages';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { catalogFor } from '../../../server/messages/catalog';
import { circuitValue, PANEL_A, panelValue } from '../../electrical/test-fixture';
import { createModelStore, type ModelStore } from '../../model/model-store';
import { baseObjects, F1, roomValue, uid, withWalls } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { deviceFieldEdit, deviceFieldsView, type DeviceFieldEdit } from './device-fields';

const ID = uid(3065);
const WALL = uid(10);
const CIRCUIT_12 = uid(201);
const CIRCUIT_14 = uid(202);

type Rec = Record<string, unknown>;

function model(geometry: Rec, attributes: Rec): Map<string, ObjectValue> {
  // One free wall from (0, 0) to (120, 0), thickness to the right, so its inside face is the left.
  const objects = withWalls(
    baseObjects(),
    10,
    [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
    ],
    false,
  );
  objects.set(
    uid(1),
    roomValue(
      [
        { x: 200, y: 0 },
        { x: 320, y: 0 },
        { x: 320, y: 120 },
        { x: 200, y: 120 },
      ],
      'Kitchen',
      null,
    ),
  );
  objects.set(PANEL_A, panelValue('Panel A', 200, null));
  const c = { poles: 1, breaker: 20, protection: null, dedicated: false, load: 1500 } as const;
  objects.set(CIRCUIT_12, circuitValue({ ...c, space: 12, name: 'Small appl. 1' }));
  objects.set(CIRCUIT_14, circuitValue({ ...c, space: 14, name: 'Small appl. 2' }));
  objects.set(ID, {
    type: 'device',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { geometry, status: 'new', level: F1, attributes },
  } as ObjectValue);
  return objects;
}

const WALL_HOST = { kind: 'wall', wallId: WALL, side: 'left', offset: 30, height: 16 };
const wallReceptacle = (attrs: Rec = {}) =>
  model({ point: { x: 30, y: 2 }, host: WALL_HOST }, { kind: 'receptacle_duplex', ...attrs });

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [ID], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  ).replace(/&#x27;/g, "'");
}

// The markup writes an inch mark as &quot;.
const q = (s: string) => s.replace(/"/g, '&quot;');

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

const dataOf = (store: ModelStore) =>
  store.getState().objects.get(ID)!.data as { geometry: Rec & { host?: Rec }; attributes: Rec };

/** Applies one inspector edit as the panel does: one applyEdit, so one undo step. */
function edit(store: ModelStore, e: DeviceFieldEdit) {
  const r = deviceFieldEdit(store.getState().objects, ID, e);
  if (r.ok) store.applyEdit(r.changes);
  return r;
}

describe('EZD-3065 device inspector: type, height to center, from wall start, circuit', () => {
  it('AC-EZD-3065-1: a wall receptacle at offset 30", height 16" shows Type, Height to center 16", From wall start 2\' 6" and Circuit', () => {
    const html = render(wallReceptacle());
    const fields = textOf(one(html, 'device-fields').inner);
    for (const label of ['Type', 'Height to center', 'From wall start', 'Circuit'])
      expect(fields).toContain(label);
    expect(html).toContain('Duplex receptacle');
    expect(attr(one(html, 'device-heightToCenter').attrs, 'value')).toBe(q('16"'));
    expect(attr(one(html, 'device-fromWallStart').attrs, 'value')).toBe(q(`2' 6"`));
    const circuit = textOf(one(html, 'device-circuit').inner);
    expect(circuit).toContain('None');
    expect(circuit).toContain('A-12 Small appl. 1');
    expect(circuit).toContain('A-14 Small appl. 2');
  });

  it('AC-EZD-3065-1: typing 42 in height stores 42", typing 4\' in from wall start stores offset 48", each one undo step', () => {
    const store = createModelStore({ objects: wallReceptacle() });
    expect(edit(store, { field: 'height', text: '42' }).ok).toBe(true);
    expect(dataOf(store).geometry.host).toEqual({ ...WALL_HOST, height: 42 });
    expect(edit(store, { field: 'fromWallStart', text: "4'" }).ok).toBe(true);
    expect(dataOf(store).geometry.host).toEqual({ ...WALL_HOST, height: 42, offset: 48 });
    store.undo();
    expect(dataOf(store).geometry.host).toEqual({ ...WALL_HOST, height: 42 });
    store.undo();
    expect(dataOf(store).geometry.host).toEqual(WALL_HOST);
    // The view reads the stored values back as the fields show them.
    store.redo();
    store.redo();
    const v = deviceFieldsView(store.getState().objects, ID)!;
    expect(v.height).toBe('42"');
    expect(v.fromWallStart).toBe(`4' 0"`);
  });

  it("AC-EZD-3065-2: an offset past the wall's inside length is refused with a message and the device is unchanged", () => {
    const store = createModelStore({ objects: wallReceptacle() });
    const before = store.getState().objects.get(ID);
    // 120" is the wall's inside length and is taken; 121" is past it.
    const r = edit(store, { field: 'fromWallStart', text: '121' });
    expect(r).toEqual({ ok: false, messageKey: 'office.device.fields.past_wall_end' });
    expect(store.getState().objects.get(ID)).toBe(before);
    expect(catalogFor('office', 'en')['office.device.fields.past_wall_end']).toBeTruthy();
    expect(edit(store, { field: 'fromWallStart', text: `10'` }).ok).toBe(true);
    expect(dataOf(store).geometry.host!.offset).toBe(120);
  });

  it('AC-EZD-3065-2: text that is not feet and inches is refused with a message and the device is unchanged', () => {
    const store = createModelStore({ objects: wallReceptacle() });
    const before = store.getState().objects.get(ID);
    for (const e of [
      { field: 'height', text: 'abc' },
      { field: 'height', text: '0' },
      { field: 'fromWallStart', text: 'two feet' },
      { field: 'fromWallStart', text: '-5' },
    ] as const) {
      expect(edit(store, e), `${e.field} ${e.text}`).toEqual({
        ok: false,
        messageKey: 'office.length.refused',
      });
      expect(store.getState().objects.get(ID)).toBe(before);
    }
  });

  it('AC-EZD-3065-3: a ceiling light shows no From wall start field and a read-only height', () => {
    const html = render(
      model({ point: { x: 260, y: 60 }, host: { kind: 'ceiling' } }, { kind: 'recessed_light' }),
    );
    one(html, 'device-fields');
    expect(elements(html, 'device-fromWallStart')).toHaveLength(0);
    expect(elements(html, 'device-heightToCenter')).toHaveLength(0);
    // Nor the height note's own Height field: a hosted device has no attributes.height.
    expect(elements(html, 'device-height')).toHaveLength(0);
    const shown = textOf(one(html, 'device-heightToCenter-readonly').inner);
    expect(shown).toBe(q('96"'));
    expect(textOf(one(html, 'device-fields').inner)).toContain('Height to center');
  });

  it('AC-EZD-3065-3: a floor receptacle shows neither From wall start nor a height', () => {
    const html = render(
      model({ point: { x: 260, y: 60 }, host: { kind: 'floor' } }, { kind: 'receptacle_floor' }),
    );
    const fields = textOf(one(html, 'device-fields').inner);
    expect(fields).not.toContain('Height to center');
    expect(fields).not.toContain('From wall start');
    expect(elements(html, 'device-fromWallStart')).toHaveLength(0);
    expect(elements(html, 'device-heightToCenter')).toHaveLength(0);
    // Nor the height note's own Height field: a hosted device has no attributes.height.
    expect(elements(html, 'device-height')).toHaveLength(0);
    expect(elements(html, 'device-heightToCenter-readonly')).toHaveLength(0);
    one(html, 'device-kind');
    one(html, 'device-circuit');
  });

  it("AC-EZD-3065-4: choosing a circuit sets the device's circuit id and choosing none clears it", () => {
    const store = createModelStore({ objects: wallReceptacle() });
    expect(edit(store, { field: 'circuit', value: CIRCUIT_14 }).ok).toBe(true);
    expect(dataOf(store).attributes.circuit).toBe(CIRCUIT_14);
    expect(deviceFieldsView(store.getState().objects, ID)!.circuit).toBe(CIRCUIT_14);
    expect(edit(store, { field: 'circuit', value: null }).ok).toBe(true);
    expect(dataOf(store).attributes.circuit).toBeNull();
    expect(deviceFieldsView(store.getState().objects, ID)!.circuit).toBeNull();
  });

  it('AC-EZD-3065-4: changing Type from receptacle to GFCI receptacle keeps host, offset, height and circuit', () => {
    const store = createModelStore({ objects: wallReceptacle({ circuit: CIRCUIT_12 }) });
    const v = deviceFieldsView(store.getState().objects, ID)!;
    expect(v.types).toContain('receptacle_gfci');
    expect(edit(store, { field: 'kind', value: 'receptacle_gfci' }).ok).toBe(true);
    const d = dataOf(store);
    expect(d.attributes.kind).toBe('receptacle_gfci');
    expect(d.geometry.host).toEqual(WALL_HOST);
    expect(d.attributes.circuit).toBe(CIRCUIT_12);
    // One undo step puts the receptacle back.
    store.undo();
    expect(dataOf(store).attributes.kind).toBe('receptacle_duplex');
  });

  it('Type lists the device types of its discipline that can sit on its host', () => {
    const v = deviceFieldsView(wallReceptacle(), ID)!;
    expect(v.types).toContain('receptacle_duplex');
    expect(v.types).toContain('switch_single');
    // Lighting and plumbing are other disciplines; the floor receptacle cannot sit on a wall.
    expect(v.types).not.toContain('recessed_light');
    expect(v.types).not.toContain('wall_sconce');
    expect(v.types).not.toContain('ice_maker_box');
    expect(v.types).not.toContain('receptacle_floor');
  });

  it('without Edit model every field is read only', () => {
    const html = render(wallReceptacle(), false);
    for (const id of [
      'device-kind',
      'device-heightToCenter',
      'device-fromWallStart',
      'device-circuit',
    ])
      expect(attr(one(html, id).attrs, 'disabled'), id).not.toBeNull();
  });
});
