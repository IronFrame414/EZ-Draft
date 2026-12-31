// EZD-3013 (AC-EZD-3013-1, -2, -4; 2.5D build spec "Model data > Device and fixture"; audit decision "Devices
// (reversal 3)"). Expected values come from the acceptance criteria: a receptacle hosted at offset 30 on a wall drawn
// (0,0) to (120,0) is at (30, 0) on the wall's inside face, and at (0, 30) once the wall runs to (0,120), the device
// unchanged; a wall-hosted device with no point parses, a floor or ceiling device with no point is refused, an unhosted
// sample device reads its stored point; every committed sample still parses and CURRENT_SCHEMA_VERSION stays 9. Run
// sides are read on the spec's sample kitchen island (fixtures/sample-kitchen.ts): three boxes 24 + 24 + 24 = 72"
// wide and 24" deep from its start (49 3/4 - 12, 169 1/2 - 75 3/4 - 12) = (37 3/4, 81 3/4) along +x, the front north.
import { describe, expect, it } from 'vitest';
import { moveSelection } from '../moves/selection';
import { SAMPLE_KITCHEN_INSIDE_DEPTH as D, sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type DeviceData,
  type ModelObject,
  type Point,
  type StoredObject,
} from '../schema';
import v1 from '../schema/samples/v1.json';
import v2 from '../schema/samples/v2.json';
import v3 from '../schema/samples/v3.json';
import v4 from '../schema/samples/v4.json';
import v5 from '../schema/samples/v5.json';
import v6 from '../schema/samples/v6.json';
import v7 from '../schema/samples/v7.json';
import v8 from '../schema/samples/v8.json';
import v9 from '../schema/samples/v9.json';
import { wallInsideSide } from '../walls/frame';
import { LEVEL_1, wallObj } from '../walls/test-utils/fixtures';
import type { WallObject } from '../walls/wall';
import { moveDevicePlace } from './device-move';
import { deviceMountHeight, devicePlanPoint } from './device-place';

type Doc = { objects: StoredObject[] };
type Device = Extract<ModelObject, { type: 'device' }>;

const WALL_ID = '00000000-0000-4000-8000-000000003013';
const DEVICE_ID = '00000000-0000-4000-8000-000000003014';

function device(geometry: DeviceData['geometry'], attrs: Partial<DeviceData['attributes']> = {}): Device {
  return {
    id: DEVICE_ID,
    type: 'device',
    data: {
      geometry,
      status: 'new',
      level: LEVEL_1,
      attributes: { kind: 'receptacle_duplex', ...attrs },
    },
  };
}

const wall = (end: { x: number; y: number }): WallObject =>
  wallObj(WALL_ID, { x: 0, y: 0 }, end, { thicknessSide: 'right' });

describe('EZD-3013 devicePlanPoint on a wall', () => {
  it('AC-EZD-3013-1: offset 30 on a wall (0,0) to (120,0) is (30, 0); the wall turned to (0,120) gives (0, 30)', () => {
    const before = wall({ x: 120, y: 0 });
    const side = wallInsideSide(before);
    const d = device({ host: { kind: 'wall', wallId: WALL_ID, side, offset: 30, height: 16 } });
    const snapshot = JSON.parse(JSON.stringify(d)) as Device;
    const p1 = devicePlanPoint(d, [before, d]);
    expect(p1!.x).toBeCloseTo(30, 9);
    expect(p1!.y).toBeCloseTo(0, 9);
    const after = wall({ x: 0, y: 120 });
    const p2 = devicePlanPoint(d, [after, d]);
    expect(p2!.x).toBeCloseTo(0, 9);
    expect(p2!.y).toBeCloseTo(30, 9);
    expect(d).toEqual(snapshot);
  });

  it('a point stored on a wall-hosted device is not read', () => {
    const w = wall({ x: 120, y: 0 });
    const d = device({
      point: { x: 500, y: 500 },
      host: { kind: 'wall', wallId: WALL_ID, side: 'left', offset: 30, height: 16 },
    });
    expect(devicePlanPoint(d, [w, d])).toEqual({ x: 30, y: 0 });
  });

  it("the other face is the wall's thickness away", () => {
    const w = wall({ x: 120, y: 0 });
    const t = w.data.attributes.thickness;
    const d = device({ host: { kind: 'wall', wallId: WALL_ID, side: 'right', offset: 30, height: 16 } });
    const p = devicePlanPoint(d, [w, d])!;
    expect(p.x).toBeCloseTo(30, 9);
    expect(p.y).toBeCloseTo(-t, 9);
  });

  it('floor, ceiling and unhosted devices read their stored point; a missing host wall reads the stored point or null', () => {
    const at = { x: 12, y: 34 };
    expect(devicePlanPoint(device({ point: at }), [])).toEqual(at);
    expect(devicePlanPoint(device({ point: at, host: { kind: 'floor' } }), [])).toEqual(at);
    expect(devicePlanPoint(device({ point: at, host: { kind: 'ceiling' } }), [])).toEqual(at);
    const host = { kind: 'wall' as const, wallId: WALL_ID, side: 'left' as const, offset: 30, height: 16 };
    expect(devicePlanPoint(device({ point: at, host }), [])).toEqual(at);
    expect(devicePlanPoint(device({ host }), [])).toBeNull();
  });
});

describe('EZD-3013 devicePlanPoint on a run side (the sample kitchen island)', () => {
  const objects = sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
  const island = objects.find((o) => o.type === 'cabinet_run' && o.data.attributes.kind === 'island')!;
  const back = D - 75.75 - 12;
  const x0 = 49.75 - 12;
  const on = (side: 'front' | 'back' | 'left' | 'right', offset: number) =>
    devicePlanPoint(
      device({ host: { kind: 'run_side', runId: island.id, side, offset, height: 12 } }),
      objects,
    );

  // EZD-3054: offsets run from the viewer's left end of the cabinets, the viewer outside the side facing the run
  // (assumptions/EZD-3053.md): the front (north) from the far (east) end, the back from the start (west) end.
  it('the back is measured from the start end, the front from the far end; the front is 24" north of the back', () => {
    expect(on('back', 10)).toEqual({ x: x0 + 10, y: back });
    expect(on('front', 10)).toEqual({ x: x0 + 72 - 10, y: back + 24 });
  });

  it('the left end is the start (west) end, from front to back; the right end the far end, from back to front', () => {
    expect(on('left', 6)).toEqual({ x: x0, y: back + 24 - 6 });
    expect(on('right', 6)).toEqual({ x: x0 + 72, y: back + 6 });
  });
});

describe('EZD-3013 deviceMountHeight', () => {
  it("a wall or run-side device's height is its host's; others their own height or null", () => {
    const host = { kind: 'wall' as const, wallId: WALL_ID, side: 'left' as const, offset: 30, height: 42 };
    expect(deviceMountHeight(device({ host }))).toBe(42);
    expect(deviceMountHeight(device({ point: { x: 0, y: 0 } }, { height: 16 }))).toBe(16);
    expect(deviceMountHeight(device({ point: { x: 0, y: 0 } }))).toBeNull();
    expect(deviceMountHeight(device({ point: { x: 0, y: 0 }, host: { kind: 'floor' } }))).toBeNull();
  });
});

describe('EZD-3013 moveDevicePlace', () => {
  const w = wall({ x: 120, y: 0 });
  const host = { kind: 'wall' as const, wallId: WALL_ID, side: 'left' as const, offset: 30, height: 16 };

  it('a wall-hosted device slides along its wall by its offset and stores no point', () => {
    const d = device({ point: { x: 30, y: 0 }, host });
    const m = moveDevicePlace(d, [w, d], { x: 20, y: 7 })!;
    expect(m.data.geometry).toEqual({ host: { ...host, offset: 50 } });
  });

  it('the offset stays between 0 and the wall length; no slide is no change', () => {
    const d = device({ host });
    expect(moveDevicePlace(d, [w, d], { x: -100, y: 0 })!.data.geometry.host).toEqual({ ...host, offset: 0 });
    expect(moveDevicePlace(d, [w, d], { x: 500, y: 0 })!.data.geometry.host).toEqual({ ...host, offset: 120 });
    expect(moveDevicePlace(d, [w, d], { x: 0, y: 9 })).toBeNull();
  });

  it('a floor device moves its point and keeps its host', () => {
    const d = device({ point: { x: 1, y: 2 }, host: { kind: 'floor' } });
    expect(moveDevicePlace(d, [d], { x: 3, y: 4 })!.data.geometry).toEqual({
      point: { x: 4, y: 6 },
      host: { kind: 'floor' },
    });
  });
});

// AC-EZD-3013-2: the stored shape.
function sampleDevice(): StoredObject {
  const doc = JSON.parse(JSON.stringify(v9)) as Doc;
  const found = doc.objects.find((o) => o.type === 'device');
  if (!found) throw new Error('no committed device sample');
  const data = found.data as { attributes: Record<string, unknown> };
  data.attributes.kind = 'receptacle_duplex';
  delete data.attributes.height;
  return found;
}
function withGeometry(geometry: Record<string, unknown>): StoredObject {
  const o = sampleDevice();
  (o.data as Record<string, unknown>).geometry = geometry;
  return o;
}

describe('EZD-3013 the device point in the schema', () => {
  it('AC-EZD-3013-2: a wall-hosted or run-side device with no stored point parses', () => {
    const wallHost = { kind: 'wall', wallId: WALL_ID, side: 'left', offset: 30, height: 16 };
    const runHost = { kind: 'run_side', runId: WALL_ID, side: 'back', offset: 30, height: 16 };
    expect(parseStoredObject(withGeometry({ host: wallHost })).ok).toBe(true);
    expect(parseStoredObject(withGeometry({ host: runHost })).ok).toBe(true);
  });

  it('AC-EZD-3013-2: a floor or ceiling device with no point is refused; with one it parses', () => {
    expect(parseStoredObject(withGeometry({ host: { kind: 'floor' } })).ok).toBe(false);
    expect(parseStoredObject(withGeometry({ host: { kind: 'ceiling' } })).ok).toBe(false);
    expect(parseStoredObject(withGeometry({ point: { x: 1, y: 2 }, host: { kind: 'floor' } })).ok).toBe(true);
    expect(parseStoredObject(withGeometry({ point: { x: 1, y: 2 }, host: { kind: 'ceiling' } })).ok).toBe(true);
  });

  it('AC-EZD-3013-2: an unhosted device from an earlier sample still reads its stored point', () => {
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    let seen = 0;
    for (const doc of samples)
      for (const o of doc.objects) {
        if (o.type !== 'device') continue;
        const stored = (o.data as { geometry: { point: { x: number; y: number }; host?: unknown } }).geometry;
        if (stored.host !== undefined) continue;
        const r = parseStoredObject(o);
        if (!r.ok) throw new Error(`refused ${o.id}`);
        expect(devicePlanPoint(r.object as Device, [])).toEqual(stored.point);
        seen++;
      }
    expect(seen).toBeGreaterThan(0);
    expect(parseStoredObject(withGeometry({})).ok).toBe(false);
  });
});

describe('EZD-3013 schema version', () => {
  it('AC-EZD-3013-4: every committed sample of every version still parses', () => {
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    for (const [i, doc] of samples.entries())
      for (const obj of doc.objects) expect(parseStoredObject(obj).ok, `v${i + 1} ${obj.id}`).toBe(true);
  });

  it('AC-EZD-3013-4: CURRENT_SCHEMA_VERSION is 9, as before this ticket', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});

describe('EZD-3013 moveSelection with a wall-hosted device', () => {
  const host = { kind: 'wall' as const, wallId: WALL_ID, side: 'left' as const, offset: 30, height: 16 };
  it('the device alone slides its offset; moved with its wall it keeps its offset and follows the wall', () => {
    const w = wall({ x: 120, y: 0 });
    const d = device({ host });
    const alone = moveSelection([w, d], [DEVICE_ID], { x: 10, y: 0 });
    expect(alone.ok && alone.changed).toEqual([{ ...d, data: { ...d.data, geometry: { host: { ...host, offset: 40 } } } }]);
    const both = moveSelection([w, d], [WALL_ID, DEVICE_ID], { x: 0, y: 10 });
    if (!both.ok) throw new Error('refused');
    expect(both.changed.map((o) => o.id)).toEqual([WALL_ID]);
    const moved = [both.changed[0]!, d];
    expect(devicePlanPoint(d, moved)).toEqual({ x: 30, y: 10 });
  });
});

// EZD-3054: a run side device moved on the plan slides along its side in its elevation's frame (offsets from the
// viewer's left end of the cabinets): on the sample island's front (north) the viewer's left is the east end, so a
// move east shortens the offset; the right (east) end runs back (south) to front, the left (west) end front to back.
describe('EZD-3054 moveDevicePlace on a run side', () => {
  const objects = sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
  const island = objects.find((o) => o.type === 'cabinet_run' && o.data.attributes.kind === 'island')!;
  const moved = (side: 'front' | 'back' | 'left' | 'right', offset: number, delta: Point) => {
    const host = { kind: 'run_side' as const, runId: island.id, side, offset, height: 16 };
    const m = moveDevicePlace(device({ host }), objects, delta);
    return m === null ? null : (m.data.geometry.host as { offset: number }).offset;
  };

  it('front: east 5 takes 5 off; back: east 5 adds 5; right end: north 4 adds 4; left end: north 4 takes 4 off', () => {
    expect(moved('front', 10, { x: 5, y: 0 })).toBe(5);
    expect(moved('back', 10, { x: 5, y: 0 })).toBe(15);
    expect(moved('right', 6, { x: 0, y: 4 })).toBe(10);
    expect(moved('left', 6, { x: 0, y: 4 })).toBe(2);
    expect(moved('front', 3, { x: 5, y: 0 })).toBe(0);
  });
});
