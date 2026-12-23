// EZD-3022 AC-EZD-3022-1. Expected numbers are the 2.5D build spec's "Device mounting defaults (editable)" table:
// receptacle 16" AFF; switch, 3-way, dimmer 48"; dedicated receptacle 48"; wall sconce 66"; ice maker box 12". The
// ticket record maps the kinds to the keys; floor and ceiling kinds have no default.
import { describe, expect, it } from 'vitest';
import { counterSpansOnWall } from '../cabinets/heights';
import type { CabinetRun } from '../cabinets/run';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type DeviceKind,
  type ModelObject,
} from '../schema';
import type { WallObject } from '../walls/wall';
import { deviceMountHeight } from './device-place';
import {
  defaultMountingHeight,
  receptaclePlacement,
  type ReceptaclePlacementHost,
} from './mounting';

describe('EZD-3022 defaultMountingHeight', () => {
  it('AC-1: with nothing stored, each kind reads the spec table', () => {
    for (const defaults of [{}, null, undefined]) {
      expect(defaultMountingHeight('receptacle_duplex', defaults)).toBe(16);
      expect(defaultMountingHeight('receptacle_gfci', defaults)).toBe(16);
      expect(defaultMountingHeight('switch_single', defaults)).toBe(48);
      expect(defaultMountingHeight('switch_3way', defaults)).toBe(48);
      expect(defaultMountingHeight('switch_dimmer', defaults)).toBe(48);
      expect(defaultMountingHeight('receptacle_dedicated', defaults)).toBe(48);
      expect(defaultMountingHeight('receptacle_240v', defaults)).toBe(48);
      expect(defaultMountingHeight('wall_sconce', defaults)).toBe(66);
      expect(defaultMountingHeight('ice_maker_box', defaults)).toBe(12);
      expect(defaultMountingHeight('recessed_light', defaults)).toBeNull();
      expect(defaultMountingHeight('receptacle_floor', defaults)).toBeNull();
    }
  });

  it('each kind reads its own row', () => {
    const d = {
      mounting_receptacle: 18,
      mounting_switch: 44,
      mounting_dedicated_receptacle: 42,
      mounting_wall_sconce: 70,
      mounting_ice_maker_box: 14,
    };
    expect(defaultMountingHeight('receptacle_duplex', d)).toBe(18);
    expect(defaultMountingHeight('receptacle_gfci', d)).toBe(18);
    expect(defaultMountingHeight('switch_dimmer', d)).toBe(44);
    expect(defaultMountingHeight('receptacle_240v', d)).toBe(42);
    expect(defaultMountingHeight('wall_sconce', d)).toBe(70);
    expect(defaultMountingHeight('ice_maker_box', d)).toBe(14);
  });

  it('a row not set or not a positive number reads as the spec number', () => {
    expect(defaultMountingHeight('switch_single', { mounting_switch: null })).toBe(48);
    expect(defaultMountingHeight('switch_single', { mounting_switch: 0 })).toBe(48);
    expect(defaultMountingHeight('switch_single', { mounting_switch: '44' })).toBe(48);
  });

  it('ceiling, floor and the wall kinds the table does not list have no default', () => {
    for (const k of [
      'ceiling_fan',
      'pendant',
      'smoke_detector',
      'co_detector',
      'smoke_co_detector',
      'speaker',
      'camera',
      'wifi_ap',
      'data',
      'tv',
      'doorbell',
      'ev_charger',
      'disconnect',
    ] as const)
      expect(defaultMountingHeight(k, { mounting_switch: 44 }), k).toBeNull();
  });
});

// EZD-3023 AC-EZD-3023-1 to -4. Expected numbers are the spec's: "Receptacle over a counter | Counter top + 6" (42" at a
// 36" counter), and type becomes GFCI"; a receptacle 16" AFF; the counter top is the base box height plus 1 1/2"
// (Cabinet heights rule 6), so 34 1/2 + 1 1/2 = 36 by default and 36 + 1 1/2 = 37 1/2 at a 36" base height, and
// 37 1/2 + 6 = 43 1/2. The sample kitchen's north base row is B18 0-18, RNG30 18-48 (no counter), B18 48-66, DW24
// 66-90, SB36 90-126, B18 126-144 (fixture offsets), on the north wall's right face; the west wall carries no
// cabinets. The message is the spec's "Over the counter: set to 42" and changed to GFCI".
describe('EZD-3023 receptaclePlacement', () => {
  const kitchen = (): ModelObject[] =>
    sampleKitchenModel().map((o) => {
      const r = parseStoredObject(o);
      if (!r.ok) throw new Error(`${o.id} ${o.type}`);
      return r.object;
    });
  const wallNamed = (objects: readonly ModelObject[], run: string): WallObject => {
    const r = objects.find(
      (o): o is CabinetRun => o.type === 'cabinet_run' && o.data.attributes.name === run,
    )!;
    return objects.find((o): o is WallObject => o.id === r.data.geometry.hostWallId)!;
  };
  // The west wall: the one the door is on (sample kitchen, west wall from its south inside end).
  const westWall = (objects: readonly ModelObject[]): WallObject =>
    objects.find(
      (o): o is WallObject =>
        o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
    )!;
  const onFace = (w: WallObject, side: 'left' | 'right' = 'right') =>
    ({ kind: 'wall', wallId: w.id, side }) as const;
  const withNorthBase = (objects: ModelObject[], base: number): ModelObject[] => {
    const north = wallNamed(objects, 'North wall');
    return objects.map((o) =>
      o.id === north.id && o.type === 'wall'
        ? {
            ...o,
            data: {
              ...o.data,
              attributes: { ...o.data.attributes, cabinetHeights: { base, wallTop: 84 } },
            },
          }
        : o,
    );
  };

  it('AC-EZD-3023-1: a duplex over the first B18 on the north wall goes to 42" as GFCI, with the message', () => {
    const objects = kitchen();
    const north = wallNamed(objects, 'North wall');
    const r = receptaclePlacement({
      objects,
      defaults: {},
      host: onFace(north),
      offset: 9,
      kind: 'receptacle_duplex',
    });
    expect(r).toEqual({
      height: 42,
      kind: 'receptacle_gfci',
      message: { rule: 'over_counter', height: 42 },
    });
    // Within the span, ends included, and over the other counter boxes too.
    for (const offset of [0, 18, 57, 78, 108, 144])
      expect(
        receptaclePlacement({
          objects,
          defaults: null,
          host: onFace(north),
          offset,
          kind: 'receptacle_duplex',
        }).height,
        String(offset),
      ).toBe(42);
  });

  it('AC-EZD-3023-2: a duplex on the west wall away from any counter stays at 16" as a duplex, with no message', () => {
    const objects = kitchen();
    const r = receptaclePlacement({
      objects,
      defaults: {},
      host: onFace(westWall(objects)),
      offset: 37.75,
      kind: 'receptacle_duplex',
    });
    expect(r).toEqual({ height: 16, kind: 'receptacle_duplex', message: null });
  });

  it('AC-EZD-3023-3: over RNG30 (no counter) a receptacle gets 16" and stays a duplex', () => {
    const objects = kitchen();
    const north = wallNamed(objects, 'North wall');
    const r = receptaclePlacement({
      objects,
      defaults: {},
      host: onFace(north),
      offset: 33,
      kind: 'receptacle_duplex',
    });
    expect(r).toEqual({ height: 16, kind: 'receptacle_duplex', message: null });
  });

  it('AC-EZD-3023-3: with the north wall base height at 36 the counter top is 37 1/2" and the receptacle lands at 43 1/2"', () => {
    const objects = withNorthBase(kitchen(), 36);
    const north = wallNamed(objects, 'North wall');
    expect(counterSpansOnWall(objects, north.id, 'right')[0]).toEqual({
      start: 0,
      end: 18,
      top: 37.5,
    });
    const r = receptaclePlacement({
      objects,
      defaults: {},
      host: onFace(north),
      offset: 9,
      kind: 'receptacle_duplex',
    });
    expect(r).toEqual({
      height: 43.5,
      kind: 'receptacle_gfci',
      message: { rule: 'over_counter', height: 43.5 },
    });
  });

  it("AC-EZD-3023-4: changing the wall's base height afterwards leaves the placed receptacle's height and kind as stored", () => {
    const objects = kitchen();
    const north = wallNamed(objects, 'North wall');
    const placed = receptaclePlacement({
      objects,
      defaults: {},
      host: onFace(north),
      offset: 9,
      kind: 'receptacle_duplex',
    });
    const device = {
      id: '00000000-0000-4000-8000-00000000abcd',
      type: 'device',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: {
          point: { x: 9, y: north.data.geometry.start.y },
          host: { kind: 'wall', wallId: north.id, side: 'right', offset: 9, height: placed.height },
        },
        status: 'new',
        level: north.data.level,
        attributes: { kind: placed.kind },
      },
    };
    const parsed = parseStoredObject(device);
    if (!parsed.ok || parsed.object.type !== 'device') throw new Error('device');
    const after = withNorthBase([...objects, parsed.object], 36);
    const stored = after.find((o) => o.id === device.id);
    if (stored?.type !== 'device') throw new Error('device');
    expect(deviceMountHeight(stored)).toBe(42);
    expect(stored.data.attributes.kind).toBe('receptacle_gfci');
  });

  it('the height above the counter is the project Defaults row, 6 while not set or not a positive number', () => {
    const objects = kitchen();
    const north = wallNamed(objects, 'North wall');
    const at = (defaults: Record<string, unknown>) =>
      receptaclePlacement({
        objects,
        defaults,
        host: onFace(north),
        offset: 9,
        kind: 'receptacle_duplex',
      }).height;
    expect(at({ mounting_receptacle_over_counter: 8 })).toBe(44);
    expect(at({ mounting_receptacle_over_counter: 0 })).toBe(42);
    expect(at({ mounting_receptacle_over_counter: '8' })).toBe(42);
  });

  it('a GFCI over the counter gets the rule; other kinds, the other face and non-wall hosts keep their default', () => {
    const objects = kitchen();
    const north = wallNamed(objects, 'North wall');
    const place = (kind: DeviceKind, host = onFace(north) as ReceptaclePlacementHost) =>
      receptaclePlacement({ objects, defaults: {}, host, offset: 9, kind });
    expect(place('receptacle_gfci')).toEqual({
      height: 42,
      kind: 'receptacle_gfci',
      message: { rule: 'over_counter', height: 42 },
    });
    expect(place('receptacle_dedicated')).toEqual({
      height: 48,
      kind: 'receptacle_dedicated',
      message: null,
    });
    expect(place('switch_single')).toEqual({ height: 48, kind: 'switch_single', message: null });
    expect(place('receptacle_duplex', onFace(north, 'left'))).toEqual({
      height: 16,
      kind: 'receptacle_duplex',
      message: null,
    });
    expect(place('receptacle_duplex', { kind: 'none' })).toEqual({
      height: 16,
      kind: 'receptacle_duplex',
      message: null,
    });
  });
});
