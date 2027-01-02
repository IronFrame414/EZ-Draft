// EZD-2241 (AC-EZD-2241-1, -3; spec readiness audit 2027-01-02 R2): DW24 placed with the Elevation's Cabinet tool
// creates its appliance's items in the same edit as the box (one undo step), as the Plan's tool does. Expected values:
// the seed's Dishwasher (20261222090000_standard_appliances.sql: circuit, water supply, drain; 1200 VA at 120 V) and the
// EZD-3031 DW24 space (24 x 24 x 34 1/2, counter); an empty unmirrored 120" wall from (0, 0) to (120, 0), its room face
// the stored line (elevation-cabinet-tool.test.tsx loneWall): a click at x 60 hosts DW24 at offset 48 (EZD-3052), so
// its centre is 60" along; the receptacle sits there at 48" (the dedicated receptacle default) or at the project's
// Defaults height, the water and drain points on the face at (60, 0).
import { describe, expect, it } from 'vitest';
import { createWallData, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ElevationFace } from '@ezdraft/geometry/elevations';
import { createModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import { elevationCabinetChoices, placeCabinetInElevation } from './elevation-cabinet-tool';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
const PANEL = 'aaf876ba-3f51-4bdc-a79b-74af4fe9ffff';

const [DW24] = elevationCabinetChoices([
  {
    id: 'c0000000-0000-4000-8000-000000000d24',
    name: 'Dishwasher space',
    subcategory: 'appliance',
    model: 'DW24',
    width: 24,
    depth: 24,
    height: 34.5,
    installSpecs: { group: 'appliance', counter: true },
    appliances: [
      {
        id: 'a0000000-0000-4000-8000-0000000000d1',
        name: 'Dishwasher',
        subcategory: 'dishwasher',
        creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
        electrical: { va: 1200, volts: 120, dedicated: true },
      },
    ],
  },
]);

type Attrs = Record<string, unknown>;
const attrsOf = (v: { data: unknown }): Attrs =>
  (v.data as { attributes?: Attrs }).attributes ?? {};
const createdOf = (objects: Objects, source: string) =>
  [...objects].filter(([, v]) => attrsOf(v).sourceCabinetId === source);

function setup(mounting?: Record<string, unknown>) {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  const store = createModelStore({
    objects: new Map([
      [
        WALL,
        {
          type: 'wall',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: made.data as unknown as Record<string, unknown>,
        },
      ],
      [
        PANEL,
        {
          type: 'panel',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { point: { x: 0, y: -40 } },
            status: 'existing',
            level: LEVEL,
            attributes: {
              name: 'Panel A',
              parentPanel: null,
              serviceSize: 200,
              mainBreaker: 200,
              spaces: 20,
            },
          },
        },
      ],
    ]),
  });
  let n = 0;
  const base = {
    store,
    newId: () => `d0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    newStatus: () => 'new' as const,
    select: () => {},
    onMessage: () => {},
  };
  const face = {
    wallId: WALL,
    side: 'left',
    insideLength: 120,
    frame: { offset: 0, along: 1 },
    mirrored: false,
    height: 96,
  } as unknown as ElevationFace;
  const before = store.getState().past.length;
  const id = placeCabinetInElevation(face, 60, DW24, {
    base,
    ...(mounting === undefined ? {} : { mounting }),
  });
  return { store, id: id!, steps: store.getState().past.length - before };
}

describe('EZD-2241 an appliance space placed with the Elevation Cabinet tool', () => {
  it('AC-EZD-2241-1: DW24 creates one dedicated circuit, one water supply and one drain at the box, in one undo step', () => {
    const { store, id, steps } = setup();
    expect(steps).toBe(1);
    const objects = store.getState().objects;
    expect((objects.get(id)!.data.geometry as { offset: number }).offset).toBe(48);
    const created = createdOf(objects, id);
    expect(created.map(([, v]) => v.type).sort()).toEqual([
      'circuit',
      'device',
      'utility_point',
      'utility_point',
    ]);
    const [, device] = created.find(([, v]) => v.type === 'device')!;
    expect((device.data.geometry as { host: unknown }).host).toEqual({
      kind: 'wall',
      wallId: WALL,
      side: 'left',
      offset: 60,
      height: 48,
    });
    const [, circuit] = created.find(([, v]) => v.type === 'circuit')!;
    expect(attrsOf(circuit)).toMatchObject({
      panel: PANEL,
      breaker: 15,
      poles: 1,
      name: 'Dishwasher',
    });
    for (const [, p] of created.filter(([, v]) => v.type === 'utility_point'))
      expect((p.data.geometry as { point: unknown }).point).toEqual({ x: 60, y: 0 });
    store.undo();
    expect(store.getState().objects.has(id)).toBe(false);
    expect(createdOf(store.getState().objects, id)).toEqual([]);
  });

  it("the project's Defaults set the created receptacle's height", () => {
    const { store, id } = setup({ mounting_dedicated_receptacle: 24 });
    const [, device] = createdOf(store.getState().objects, id).find(
      ([, v]) => v.type === 'device',
    )!;
    expect((device.data.geometry as { host: { height: number } }).host.height).toBe(24);
  });
});
