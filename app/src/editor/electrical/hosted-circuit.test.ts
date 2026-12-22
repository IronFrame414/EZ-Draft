// EZD-3013 AC-EZD-3013-3 "A circuit through two wall-hosted devices draws its run and computes its wire length from
// their worked-out points, equal to the result for two free-point devices stored at those same points and heights."
// Expected values from the spec, never the code: a wall drawn (0,0) to (120,0) whose stored line is its left face
// (thicknessSide 'right'; walls are drawn to the inside finished face, Q-0575), receptacles hosted on that face at
// offsets 30 and 90, 16 in. to their centre (2.5D build spec Device table "offset, height | inches | Wall-hosted: along
// the wall and center height AFF"), so their plan points are (30, 0) and (90, 0). The twins are free points stored at
// (30, 0) and (90, 0) with attributes.height 16.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type DrawingItem,
  type ModelObject,
} from '@ezdraft/geometry';
import { countTakeoff } from '@ezdraft/geometry/takeoff';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Objects } from '../model/patches';
import { F1, uid } from '../tools/test-utils/fixtures';
import { circuitItems } from './circuit-drawing';
import { circuitDeviceIds } from './circuits';

const WALL = uid(0x3013_01);
const PANEL = uid(0x3013_02);
const CIRCUIT = uid(0x3013_03);
const D1 = uid(0x3013_04);
const D2 = uid(0x3013_05);
const RADIUS = 4;

const v = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});

function model(hosted: boolean, height = 16): Objects {
  const device = (offset: number) =>
    v('device', {
      geometry: hosted
        ? { host: { kind: 'wall', wallId: WALL, side: 'left', offset, height } }
        : { point: { x: offset, y: 0 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'receptacle_duplex', circuit: CIRCUIT, ...(hosted ? {} : { height }) },
    });
  return new Map<string, ObjectValue>([
    [F1, v('floor', { name: 'Floor 1', order: 1 })],
    [
      WALL,
      v('wall', {
        geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
        status: 'new',
        level: F1,
        attributes: {
          thickness: 4.5,
          thicknessSide: 'right',
          height: 96,
          topCutToCeiling: false,
          bearing: false,
          layers: [{ material: 'stud', thickness: 4.5 }],
        },
      }),
    ],
    [
      PANEL,
      v('panel', {
        geometry: { point: { x: 0, y: 60 } },
        status: 'existing',
        level: F1,
        attributes: { name: 'A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
      }),
    ],
    [
      CIRCUIT,
      v('circuit', {
        status: 'new',
        level: F1,
        attributes: {
          panel: PANEL,
          space: 1,
          poles: 1,
          name: 'Receptacles',
          breaker: 20,
          protection: null,
          dedicated: false,
          load: 360,
          order: [D1, D2],
        },
      }),
    ],
    [D1, device(30)],
    [D2, device(90)],
  ]);
}

function parsed(o: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, x] of o) {
    const r = parseStoredObject({ id, type: x.type, schema_version: x.schemaVersion, data: x.data });
    if (!r.ok) throw new Error(`${x.type} ${id} does not parse`);
    out.push(r.object);
  }
  return out;
}

const draw = (o: Objects) =>
  circuitItems(
    parsed(o).filter((x) => x.type !== 'floor'),
    8,
    { all: o, circuit: CIRCUIT, homeRuns: true, radiusOf: () => RADIUS },
  );
const lines = (items: DrawingItem[]) =>
  items.filter((i): i is Extract<DrawingItem, { kind: 'line' }> => i.kind === 'line');

describe('EZD-3013 AC-3 a circuit through wall-hosted devices', () => {
  it('both models parse and the circuit runs through both devices in order', () => {
    expect(circuitDeviceIds(model(true), CIRCUIT)).toEqual([D1, D2]);
    expect(circuitDeviceIds(model(false), CIRCUIT)).toEqual([D1, D2]);
  });

  it('draws its run between the worked-out points (30, 0) and (90, 0), as the free-point twins draw it', () => {
    const hosted = draw(model(true));
    expect(hosted).toEqual(draw(model(false)));
    // The circuit line joins the two symbols' edges: 30 + 4 to 90 - 4 along y = 0.
    const run = lines(hosted).find(
      (l) => Math.abs(l.from.y) < 1e-9 && Math.abs(l.to.y) < 1e-9 && Math.abs(l.from.x - 34) < 1e-9,
    );
    expect(run, 'circuit line').toBeDefined();
    expect(run!.to.x).toBeCloseTo(86, 9);
  });

  it('computes the wire takeoff from the worked-out points and the host height, as the twins do', () => {
    const settings = { countertopWaste: null, wireSlack: 15 };
    const wire = (o: Objects) =>
      countTakeoff(parsed(o), settings).filter((l) => l.item === 'wire');
    const hosted = wire(model(true));
    expect(hosted).toHaveLength(1);
    expect(hosted).toEqual(wire(model(false)));
  });

  it('the wire rises come down to the host height (42), not the receptacle\'s usual 16, as for twins stored at 42', () => {
    const settings = { countertopWaste: null, wireSlack: 15 };
    const wire = (o: Objects) =>
      countTakeoff(parsed(o), settings).filter((l) => l.item === 'wire');
    const at42 = wire(model(true, 42));
    expect(at42).toEqual(wire(model(false, 42)));
    // Each device's wire comes down to it and goes back up: 26" less rise at each of two devices.
    expect(at42[0]!.qty).not.toEqual(wire(model(true, 16))[0]!.qty);
  });
});
