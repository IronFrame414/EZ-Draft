// EZD-3125 (2.5D build spec "Selections and materials > Surfaces that take a selection": "Floor of each room", "Ceiling
// of each room, including soffit and tray faces", "Cabinet boxes, doors and drawer fronts, end panels", "Counters",
// "Fixtures, appliances, hardware, lights", "Trim: base, casing, crown"; "Wall zones"; ticket "a wall face zone once
// EZD-3122 lands"; vault/build/assumptions/EZD-3125.md): the slots the Material section lists for one selected object,
// and the change a pick or Clear makes, one undo step that the stored schema takes back after reload.
import {
  parseStoredObject,
  sampleKitchenModel,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { objectSlots, slotChange, slotKeysOf } from './object-slots';

const SEL = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
const BAND_LOW = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const BAND_TOP = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
const AREA = '2c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f';
const SPLASH = '3d4e5f6a-7b8c-4d9e-9f0a-2b3c4d5e6f7a';

const kitchen = (): Map<string, ObjectValue> =>
  new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );

const entries = (objects: Objects, type: string) => [...objects].filter(([, v]) => v.type === type);
const idOf = (objects: Objects, type: string) => entries(objects, type)[0]![0];

function parsed(id: string, v: ObjectValue): ModelObject {
  const r = parseStoredObject(
    JSON.parse(JSON.stringify({ id, type: v.type, schema_version: v.schemaVersion, data: v.data })) as StoredObject,
  );
  expect(r.ok, v.type).toBe(true);
  return (r as { ok: true; object: ModelObject }).object;
}

/** The kitchen with its first wall's left face in two bands (to 36", then the rest) and a right-face backsplash and area. */
function withZones(): { objects: Map<string, ObjectValue>; wallId: string } {
  const objects = kitchen();
  // The first wall the sample draws is demo; the next is the existing south wall.
  const [wallId, wall] = entries(objects, 'wall').find(([, v]) => v.data.status !== 'demo')!;
  const attributes = {
    ...(wall.data.attributes as Record<string, unknown>),
    faces: {
      left: [
        { id: BAND_LOW, top: 36, selectionId: null },
        { id: BAND_TOP, top: null, selectionId: null },
      ],
      right: [],
    },
    faceAreas: {
      left: [],
      right: [
        { id: SPLASH, kind: 'backsplash', setTop: 54, selectionId: null },
        { id: AREA, kind: 'area', start: 0, end: 36, top: 72, selectionId: null },
      ],
    },
  };
  objects.set(wallId, { ...wall, data: { ...wall.data, attributes } });
  parsed(wallId, objects.get(wallId)!);
  return { objects, wallId };
}

describe('EZD-3125 the slots of one selected object', () => {
  it('a room lists floor, ceiling, base trim, casing and crown', () => {
    const objects = kitchen();
    expect(objectSlots(objects, idOf(objects, 'room')).map((s) => s.key)).toEqual([
      'floor',
      'ceiling',
      'trim_base',
      'trim_casing',
      'trim_crown',
    ]);
  });

  it('a cabinet box lists box, fronts, end panels and hardware, all empty in the sample kitchen', () => {
    const objects = kitchen();
    const slots = objectSlots(objects, idOf(objects, 'cabinet_box'));
    expect(slots.map((s) => [s.key, s.selectionId])).toEqual([
      ['box', null],
      ['fronts', null],
      ['end_panels', null],
      ['hardware', null],
    ]);
  });

  it('a light device has a body slot; a receptacle has none', () => {
    const objects = kitchen();
    const devices = entries(objects, 'device');
    const light = devices.find(([, v]) => (v.data.attributes as { kind: string }).kind === 'recessed_light')!;
    expect(objectSlots(objects, light[0]).map((s) => s.key)).toEqual(['body']);
    expect(slotKeysOf('device', { kind: 'receptacle_duplex' })).toEqual([]);
  });

  it('counters, fixtures and soffits take one slot; only a tray ceiling shape takes its face', () => {
    expect(slotKeysOf('countertop_piece', {})).toEqual(['counter']);
    expect(slotKeysOf('fixture', {})).toEqual(['body']);
    expect(slotKeysOf('soffit', {})).toEqual(['soffit_face']);
    expect(slotKeysOf('ceiling_shape', { kind: 'tray' })).toEqual(['tray_face']);
    expect(slotKeysOf('ceiling_shape', { kind: 'coffer' })).toEqual([]);
    expect(slotKeysOf('opening', {})).toEqual([]);
  });

  it('a demo object lists no slot', () => {
    const objects = kitchen();
    const [id, v] = entries(objects, 'cabinet_box')[0]!;
    objects.set(id, { ...v, data: { ...v.data, status: 'demo' } });
    expect(objectSlots(objects, id)).toEqual([]);
  });

  it('a wall lists each band of its left face, then the right face’s backsplash and area; a face with no zones none', () => {
    const { objects, wallId } = withZones();
    expect(objectSlots(objects, wallId).map((s) => [s.key, s.place])).toEqual([
      [`faces.left.${BAND_LOW}`, { kind: 'band', face: 'left', n: 1 }],
      [`faces.left.${BAND_TOP}`, { kind: 'band', face: 'left', n: 2 }],
      [`faceAreas.right.${SPLASH}`, { kind: 'backsplash', face: 'right' }],
      [`faceAreas.right.${AREA}`, { kind: 'area', face: 'right', n: 1 }],
    ]);
    expect(objectSlots(kitchen(), wallId)).toEqual([]);
  });
});

describe('EZD-3125 a pick or Clear is one undo step that survives reload', () => {
  it('on a wall band it sets that band’s selection only', () => {
    const { objects, wallId } = withZones();
    const store = createModelStore({ objects });
    const before = store.getState().objects.get(wallId);
    store.applyEdit([slotChange(store.getState().objects, wallId, `faces.left.${BAND_LOW}`, SEL)!]);
    expect(store.getState().past).toHaveLength(1);
    const back = parsed(wallId, store.getState().objects.get(wallId)!);
    const attrs = (back.data as { attributes: unknown }).attributes as { faces: { left: { selectionId: string | null }[] } };
    expect(attrs.faces.left.map((b) => b.selectionId)).toEqual([SEL, null]);
    expect(objectSlots(store.getState().objects, wallId).filter((s) => s.selectionId !== null)).toHaveLength(1);

    store.applyEdit([slotChange(store.getState().objects, wallId, `faces.left.${BAND_LOW}`, null)!]);
    expect(store.getState().objects.get(wallId)).toEqual(before);
    store.undo();
    expect(objectSlots(store.getState().objects, wallId)[0]!.selectionId).toBe(SEL);
  });

  it('on a room floor it stores { selectionId } under materials', () => {
    const objects = kitchen();
    const id = idOf(objects, 'room');
    const change = slotChange(objects, id, 'floor', SEL)!;
    const back = parsed(id, change.value!);
    expect(((back.data as { attributes: unknown }).attributes as { materials?: unknown }).materials).toEqual({ floor: { selectionId: SEL } });
  });

  it('nothing changes for a slot the object does not take, an unknown zone, or the same value', () => {
    const objects = kitchen();
    const box = idOf(objects, 'cabinet_box');
    expect(slotChange(objects, box, 'floor', SEL)).toBeNull();
    expect(slotChange(objects, box, 'fronts', null)).toBeNull();
    expect(slotChange(objects, withZones().wallId, `faces.left.${BAND_LOW}`, SEL)).toBeNull();
    expect(slotChange(objects, 'no-such-object', 'box', SEL)).toBeNull();
  });
});
