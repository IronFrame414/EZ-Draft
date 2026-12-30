// EZD-3061 (AC-EZD-3061-1, -2; 2.5D build spec "Input and editing > Placement behavior" "Ceiling item: clicking in
// plan places it at the room's ceiling height"; ticket "outside any room it reads the level's default wall height
// (96"). Floor items sit at 0."). Expected values from the AC and the spec's sample kitchen (96" walls, so a 96" flat
// ceiling): a ceiling light in the kitchen reads 96", under a soffit dropped 12" it reads 96 - 12 = 84", outside every
// room 96", and a floor receptacle 0.
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  SAMPLE_KITCHEN_INSIDE_WIDTH as W,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { parseStoredObject, type DeviceData, type ModelObject, type StoredObject } from '../schema';
import { ceilingHeightOver, hostedDeviceHeight } from './hosted-height';

type Device = Extract<ModelObject, { type: 'device' }>;
const SOFFIT_ID = '00000000-0000-4000-8000-000000003061';
const DEVICE_ID = '00000000-0000-4000-8000-000000003062';

function parsed(stored: readonly StoredObject[]): ModelObject[] {
  return stored.map((s) => {
    const r = parseStoredObject(s);
    if (!r.ok) throw new Error(`sample object ${s.type} does not parse`);
    return r.object;
  });
}

const kitchen = () => sampleKitchenModel();
const levelOf = (stored: readonly StoredObject[]) => stored.find((o) => o.type === 'floor')!.id;

// A 12" soffit along the north wall, 24" deep, inside the kitchen.
function withSoffit(stored: StoredObject[]): StoredObject[] {
  return [
    ...stored,
    {
      id: SOFFIT_ID,
      type: 'soffit',
      schema_version: stored[0]!.schema_version,
      data: {
        geometry: {
          boundary: [
            { x: 0, y: D - 24 },
            { x: W, y: D - 24 },
            { x: W, y: D },
            { x: 0, y: D },
          ],
        },
        status: 'new',
        level: levelOf(stored),
        attributes: { dropHeight: 12, materials: {} },
      },
    },
  ];
}

function device(
  level: string,
  geometry: DeviceData['geometry'],
  kind: DeviceData['attributes']['kind'],
): Device {
  const r = parseStoredObject({
    id: DEVICE_ID,
    type: 'device',
    schema_version: kitchen()[0]!.schema_version,
    data: { geometry, status: 'new', level, attributes: { kind } },
  });
  if (!r.ok) throw new Error('device does not parse');
  return r.object as Device;
}

describe('EZD-3061 hosted device heights', () => {
  it('AC-EZD-3061-1: a ceiling light inside the sample kitchen reads 96"', () => {
    const stored = kitchen();
    const objects = parsed(stored);
    const light = device(
      levelOf(stored),
      { point: { x: 72, y: 84 }, host: { kind: 'ceiling' } },
      'recessed_light',
    );
    expect(hostedDeviceHeight(light, objects)).toBe(96);
  });

  it('AC-EZD-3061-1: the same click under a soffit dropped 12" reads 84"', () => {
    const stored = withSoffit(kitchen());
    const objects = parsed(stored);
    const level = levelOf(stored);
    const under = device(
      level,
      { point: { x: 72, y: D - 12 }, host: { kind: 'ceiling' } },
      'recessed_light',
    );
    expect(hostedDeviceHeight(under, objects)).toBe(84);
    // Outside the soffit, the room's flat 96" still.
    expect(ceilingHeightOver(objects, level, { x: 72, y: 84 })).toBe(96);
  });

  it('outside every room a ceiling item reads the level default wall height, 96"', () => {
    const stored = kitchen();
    const objects = parsed(stored);
    expect(ceilingHeightOver(objects, levelOf(stored), { x: -200, y: -200 })).toBe(96);
  });

  it('AC-EZD-3061-2: a floor receptacle sits at 0', () => {
    const stored = kitchen();
    const r = device(
      levelOf(stored),
      { point: { x: 72, y: 84 }, host: { kind: 'floor' } },
      'receptacle_floor',
    );
    expect(hostedDeviceHeight(r, parsed(stored))).toBe(0);
  });
});
