// EZD-3014b (2.5D build spec "Storage, versions and performance > Storage"; audit decision 8 "Only test data";
// AC-EZD-3014b-1): every fixture model and generated model in this package is read at version 9 and is in the new
// model shapes. A hosted opening carries an offset (EZD-3005) that puts it at its stored centre; a cabinet member
// carries a host and an offset (EZD-3006, EZD-3007); a device carries a host its kind may take (EZD-3008, EZD-3009),
// and a wall or run-side host its offset and height, which put it at its stored plan point. The committed samples
// v1.json to v8.json are not fixtures: they prove the earlier versions still load (samples-unchanged.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateBenchmarkModel } from '../benchmark/benchmark';
import { generateHouseFloorModel } from '../benchmark/house-floor';
import { deviceHostAllowed } from '../electrical/device-kinds';
import { devicePlanPoint } from '../electrical/device-place';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { openingObj } from '../moves/test-utils/fixtures';
import { offsetOfPoint } from '../walls/frame';
import { door, ID, roomWalls, windowObj } from '../walls/test-utils/fixtures';
import type { WallObject } from '../walls/wall';
import {
  CURRENT_SCHEMA_VERSION,
  migrateStoredObject,
  parseStoredObject,
  type DeviceData,
  type ModelObject,
  type StoredObject,
} from '.';

const TOL = 1e-6;
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CABINET_MEMBERS = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

const close = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) <= TOL && Math.abs(a.y - b.y) <= TOL;

/** One line per way the model falls short of the new shapes; empty when every object is in them. */
function fixtureShapeProblems(stored: readonly StoredObject[]): string[] {
  const problems: string[] = [];
  const objects: ModelObject[] = [];
  for (const s of stored) {
    const at9 = migrateStoredObject(s);
    if (at9 === null || at9.schema_version !== CURRENT_SCHEMA_VERSION) {
      problems.push(`${s.id}: not read at version ${CURRENT_SCHEMA_VERSION}`);
      continue;
    }
    const parsed = parseStoredObject(at9);
    if (!parsed.ok) problems.push(`${s.id} (${s.type}): does not parse (${parsed.issue.issue})`);
    else objects.push(parsed.object);
  }
  const wallOf = (id: string): WallObject | undefined =>
    objects.find(
      (o): o is WallObject => o.type === 'wall' && o.id.toLowerCase() === id.toLowerCase(),
    );

  for (const o of objects) {
    if (o.type === 'opening') {
      const g = o.data.geometry;
      if (g.hostWallId === null) continue;
      if (typeof g.offset !== 'number') {
        problems.push(`${o.id}: hosted opening has no offset`);
        continue;
      }
      const host = wallOf(g.hostWallId);
      if (host !== undefined && Math.abs(offsetOfPoint(host, g.center) - g.offset) > TOL)
        problems.push(`${o.id}: opening offset ${g.offset} does not put it at its centre`);
    } else if (CABINET_MEMBERS.has(o.type)) {
      const g = (o.data as { geometry?: { host?: unknown; offset?: unknown } }).geometry;
      if (g === undefined || g.host === undefined || typeof g.offset !== 'number')
        problems.push(`${o.id}: cabinet has no host and offset`);
    } else if (o.type === 'device') {
      const { host, point } = o.data.geometry;
      if (host === undefined) {
        problems.push(`${o.id}: device has no host`);
        continue;
      }
      if (!deviceHostAllowed(o.data.attributes.kind, host.kind))
        problems.push(`${o.id}: a ${o.data.attributes.kind} may not sit on a ${host.kind} host`);
      if ((host.kind === 'wall' || host.kind === 'run_side') && point !== undefined) {
        const placed = devicePlanPoint(o as { data: DeviceData }, objects);
        if (placed !== null && !close(placed, point))
          problems.push(`${o.id}: device host does not put it at its stored point`);
      }
    }
  }
  return problems;
}

const asStored = (objects: readonly ModelObject[]): StoredObject[] =>
  objects.map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }));

function modelJsonFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...modelJsonFiles(p));
    else if (entry.name.endsWith('.model.json')) out.push(p);
  }
  return out.sort();
}

// The generated models and the test fixture builders of this package, each built as its tests build it.
const GENERATED: readonly [string, () => StoredObject[]][] = [
  ['benchmark/benchmark.ts', generateBenchmarkModel],
  ['benchmark/house-floor.ts', generateHouseFloorModel],
  ['fixtures/sample-kitchen.ts', sampleKitchenModel],
  ['walls/test-utils/fixtures.ts', () => asStored([...roomWalls(144, 120), door(), windowObj()])],
  [
    'moves/test-utils/fixtures.ts',
    () => {
      const walls = roomWalls(144, 120);
      return asStored([...walls, openingObj(ID.D1, 'door', walls[1]!, { x: 144, y: 60 })]);
    },
  ],
];

describe('EZD-3014b fixture models in the new shapes (AC-EZD-3014b-1)', () => {
  it('finds the committed model fixtures (the three takeoff models and the 3D kitchen)', () => {
    const found = modelJsonFiles(SRC).map((f) => path.relative(SRC, f));
    for (const f of [
      'scene3d/fixtures/kitchen-3d.model.json',
      'takeoff/fixtures/act.model.json',
      'takeoff/fixtures/counts.model.json',
      'takeoff/fixtures/kitchen-bath.model.json',
    ])
      expect(found).toContain(f);
  });

  it.each(modelJsonFiles(SRC).map((f) => [path.relative(SRC, f), f]))('%s', (_name, file) => {
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { objects: StoredObject[] };
    expect(fixtureShapeProblems(doc.objects)).toEqual([]);
  });

  it.each(GENERATED)('%s', (_name, build) => {
    expect(fixtureShapeProblems(build())).toEqual([]);
  });

  it('flags each old shape: an opening with no offset, a box with no host, a wall device with no host', () => {
    const walls = roomWalls(144, 120);
    const d = door();
    const noOffset = {
      ...d,
      data: { ...d.data, geometry: { center: { x: 144, y: 60 }, hostWallId: ID.W2, axis: null } },
    } as ModelObject;
    const wrongOffset = {
      ...d,
      id: ID.N1,
      data: {
        ...d.data,
        geometry: { center: { x: 144, y: 60 }, hostWallId: ID.W2, axis: null, offset: 72 },
      },
    } as ModelObject;
    const box: StoredObject = {
      id: ID.X,
      type: 'cabinet_box',
      schema_version: 9,
      data: {
        status: 'new',
        level: walls[0]!.data.level,
        attributes: {
          code: 'B18',
          boxType: 'base',
          width: 18,
          depth: 24,
          height: 34.5,
          faceLayout: 'drawer_door_1',
          hingeSide: 'left',
          finishedEnds: 'none',
          catalogItemId: null,
          finish: null,
        },
      },
    };
    const receptacle: StoredObject = {
      id: ID.Z,
      type: 'device',
      schema_version: 9,
      data: {
        geometry: { point: { x: 72, y: 0 } },
        status: 'new',
        level: walls[0]!.data.level,
        attributes: { kind: 'receptacle_duplex' },
      },
    };
    const problems = fixtureShapeProblems([
      ...asStored([...walls, noOffset, wrongOffset]),
      box,
      receptacle,
    ]);
    expect(problems).toEqual([
      `${ID.D1}: hosted opening has no offset`,
      `${ID.N1}: opening offset 72 does not put it at its centre`,
      `${ID.X}: cabinet has no host and offset`,
      `${ID.Z}: device has no host`,
    ]);
  });
});
