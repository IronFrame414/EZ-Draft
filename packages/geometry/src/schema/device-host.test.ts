// EZD-3008 (AC-EZD-3008-1 to -3; 2.5D build spec "Device and fixture"; audit decisions "Devices (reversal 3)" and
// "Spec Q9"). Expected values come from the acceptance criteria: a wall host with offset 30 and height 16 parses and
// round-trips, as do floor, ceiling and run-side hosts; offset or height on a floor or ceiling host, a wall host with
// no offset or no height, a negative offset and a height of 0 are refused; a device with no host reads as a free
// point; sourceCabinetId parses; a wall-hosted device with attributes.height is refused; every earlier sample still
// parses and CURRENT_SCHEMA_VERSION is 9, the number in migrate.ts before this ticket.
import { describe, expect, test } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  migrateStoredObject,
  parseStoredObject,
  type DeviceData,
  type StoredObject,
} from './index';
import v1 from './samples/v1.json';
import v2 from './samples/v2.json';
import v3 from './samples/v3.json';
import v4 from './samples/v4.json';
import v5 from './samples/v5.json';
import v6 from './samples/v6.json';
import v7 from './samples/v7.json';
import v8 from './samples/v8.json';
import v9 from './samples/v9.json';

type Doc = { objects: StoredObject[] };
type Rec = Record<string, unknown>;

const WALL_ID = '5b1f3c52-8d1e-4a57-9a43-0f3c2d7e9a10';
const RUN_ID = '7c2e4d63-9e2f-4b68-8b54-1a4d3e8f0b21';
const CABINET_ID = '8d3f5e74-af30-4c79-9c65-2b5e4f901c32';

function baseDevice(): StoredObject {
  const doc = JSON.parse(JSON.stringify(v9)) as Doc;
  const found = doc.objects.find((o) => o.type === 'device');
  if (!found) throw new Error('no committed device sample');
  // A duplex receptacle: the committed device sample with its kind changed, so the host is one the kind can carry.
  ((found.data as Rec).attributes as Rec).kind = 'receptacle_duplex';
  return found;
}
function withHost(host: unknown, attrs: Rec = {}): StoredObject {
  const o = baseDevice();
  const data = o.data as Rec;
  (data.geometry as Rec).host = host;
  const a = data.attributes as Rec;
  delete a.height;
  Object.assign(a, attrs);
  return o;
}
const parses = (o: StoredObject) => parseStoredObject(o).ok;
const geometryOf = (o: StoredObject) => {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.issue)}`);
  return (r.object.data as DeviceData).geometry;
};

const WALL = { kind: 'wall', wallId: WALL_ID, side: 'left', offset: 30, height: 16 };
const RUN_SIDE = { kind: 'run_side', runId: RUN_ID, side: 'back', offset: 30, height: 16 };

describe('EZD-3008 device hosts', () => {
  test('AC-EZD-3008-1: a wall host with offset 30 and height 16 parses and round-trips', () => {
    const o = withHost(WALL);
    const g = geometryOf(o);
    expect(g.host).toEqual(WALL);
    expect(g.point).toEqual((o.data as DeviceData).geometry.point);
    const again = JSON.parse(JSON.stringify({ ...o, data: { ...(o.data as Rec), geometry: g } })) as StoredObject;
    expect(migrateStoredObject(again)).toEqual(o);
    expect(geometryOf(again)).toEqual(g);
  });

  test('AC-EZD-3008-1: floor and ceiling hosts with a point, and a run-side host, parse and round-trip', () => {
    for (const host of [{ kind: 'floor' }, { kind: 'ceiling' }, RUN_SIDE]) {
      const o = withHost(host);
      const g = geometryOf(o);
      expect(g.host, host.kind).toEqual(host);
      expect(g.point, host.kind).toEqual({ x: expect.any(Number), y: expect.any(Number) });
      expect(geometryOf(JSON.parse(JSON.stringify(o)) as StoredObject), host.kind).toEqual(g);
    }
    for (const side of ['front', 'back', 'left', 'right'])
      expect(parses(withHost({ ...RUN_SIDE, side })), side).toBe(true);
  });

  test('AC-EZD-3008-1: offset or height on a floor or ceiling host is refused', () => {
    for (const kind of ['floor', 'ceiling']) {
      expect(parses(withHost({ kind, offset: 30 })), `${kind} offset`).toBe(false);
      expect(parses(withHost({ kind, height: 16 })), `${kind} height`).toBe(false);
      expect(parses(withHost({ kind, offset: 30, height: 16 })), `${kind} both`).toBe(false);
    }
  });

  test('AC-EZD-3008-1: a wall host with no offset or no height is refused', () => {
    const without = (host: Rec, key: string): Rec => {
      const h = { ...host };
      delete h[key];
      return h;
    };
    for (const host of [WALL, RUN_SIDE]) {
      expect(parses(withHost(without(host, 'offset'))), `${host.kind} no offset`).toBe(false);
      expect(parses(withHost(without(host, 'height'))), `${host.kind} no height`).toBe(false);
    }
  });

  test('AC-EZD-3008-1: a negative offset and a height of 0 are refused', () => {
    expect(parses(withHost({ ...WALL, offset: -1 }))).toBe(false);
    expect(parses(withHost({ ...WALL, height: 0 }))).toBe(false);
    expect(parses(withHost({ ...RUN_SIDE, offset: -1 }))).toBe(false);
    expect(parses(withHost({ ...RUN_SIDE, height: 0 }))).toBe(false);
  });

  test('AC-EZD-3008-2: a device with no host still parses and reads as a free point', () => {
    const o = baseDevice();
    expect((o.data as Rec).geometry).not.toHaveProperty('host');
    const g = geometryOf(o);
    expect(g.host).toBeUndefined();
    expect(g.point).toEqual((o.data as DeviceData).geometry.point);
  });

  test('AC-EZD-3008-2: a device with sourceCabinetId parses', () => {
    const r = parseStoredObject(withHost(WALL, { sourceCabinetId: CABINET_ID }));
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.object.data as DeviceData).attributes.sourceCabinetId).toBe(CABINET_ID);
    expect(parses(withHost(undefined, { sourceCabinetId: CABINET_ID }))).toBe(true);
    expect(parses(withHost(undefined, { sourceCabinetId: null }))).toBe(true);
    expect(parses(withHost(undefined, { sourceCabinetId: 'not-a-uuid' }))).toBe(false);
  });

  test('AC-EZD-3008-2: a wall-hosted (or any hosted) device that also has attributes.height is refused', () => {
    expect(parses(withHost(WALL))).toBe(true);
    expect(parses(withHost(WALL, { height: 16 }))).toBe(false);
    expect(parses(withHost(RUN_SIDE, { height: 16 }))).toBe(false);
    expect(parses(withHost({ kind: 'floor' }, { height: 16 }))).toBe(false);
    expect(parses(withHost({ kind: 'ceiling' }, { height: 16 }))).toBe(false);
    // A free-point device keeps its EZD-603 height.
    expect(parses(withHost(undefined, { height: 16 }))).toBe(true);
  });
});

describe('EZD-3008 schema version', () => {
  test('AC-EZD-3008-3: every committed sample of every version still parses', () => {
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    for (const [i, doc] of samples.entries())
      for (const obj of doc.objects)
        expect(parseStoredObject(obj).ok, `v${i + 1} ${obj.id}`).toBe(true);
  });

  test('AC-EZD-3008-3: CURRENT_SCHEMA_VERSION is 9, as before this ticket', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
