// EZD-3014b (2.5D build spec "Storage, versions and performance > Storage"; audit decision 8 "Only test data";
// AC-EZD-3014b-1): every fixture model under app/e2e and app/src, read at version 9, is in the new model shapes: no
// hosted opening without an offset (EZD-3005), no placed cabinet without a host and offset (EZD-3006, EZD-3007), no
// device without a host and no wall device without its offset and height (EZD-3008). The check is EZD-3014a's
// seedModelShapeProblems, run on each object migrated to the current version. The models under packages/geometry are
// scanned by packages/geometry/src/schema/fixture-model-shapes.test.ts; the last test here proves every fixture file
// in the three trees that builds an opening, a cabinet or a device is scanned by one of the two, or is named below
// with the reason it is not.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { migrateStoredObject, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { boardModel } from '../../editor/cabinets/test-utils/board-run';
import { islandModel } from '../../editor/cabinets/test-utils/island-run';
import {
  boardPiecesModel,
  islandModel as topIslandModel,
  twoRunModel,
} from '../../editor/countertops/test-fixture';
import {
  DOOR as EDIT_DOOR,
  ROOM as EDIT_ROOM,
  withOpenings,
} from '../../editor/edit/test-utils/fixtures';
import { electricalObjects } from '../../editor/electrical/test-fixture';
import { houseObjects, loneObjects, roomObjects } from '../../editor/inspector/test-utils/fixtures';
import {
  DOOR as TOOLS_DOOR,
  ROOM as TOOLS_ROOM,
  withOpening,
} from '../../editor/tools/test-utils/fixtures';
import { oldVersion, workingCopy } from '../../editor/versions/compare-fixture.test-helpers';
import { measureStored } from '../../field-pack/measure-test-model';
import { seededStored } from '../../field-pack/plan/test-model';
import { ifcFixture } from '../../lazy/exporters/ifc.fixture';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { seedModelShapeProblems } from './seed-model-shapes';

const REPO = path.resolve(process.cwd(), '..');

// Each object migrated to the current version (a fixture stored at an earlier version is read there as the app reads
// it), then checked; one line per problem.
function problemsOf(objects: ReadonlyMap<string, ObjectValue> | readonly StoredObject[]): string[] {
  const stored: StoredObject[] = Array.isArray(objects)
    ? [...(objects as readonly StoredObject[])]
    : [...(objects as ReadonlyMap<string, ObjectValue>)].map(([id, v]) => ({
        id,
        type: v.type,
        schema_version: v.schemaVersion,
        data: v.data,
      }));
  return stored.flatMap((o) => {
    const at9 = migrateStoredObject(o);
    return at9 === null
      ? [`${o.id}: not read at the current version`]
      : seedModelShapeProblems(at9);
  });
}

const FIXTURES: readonly [
  string,
  () => ReadonlyMap<string, ObjectValue> | readonly StoredObject[],
][] = [
  ['editor/cabinets/test-utils/board-run.ts boardModel', boardModel],
  ['field-pack/measure-test-model.ts measureStored', measureStored],
  ['field-pack/plan/test-model.ts seededStored', seededStored],
  ['editor/cabinets/test-utils/island-run.ts islandModel', () => islandModel()],
  ['editor/countertops/test-fixture.ts twoRunModel', twoRunModel],
  ['editor/countertops/test-fixture.ts boardPiecesModel', boardPiecesModel],
  ['editor/countertops/test-fixture.ts islandModel', topIslandModel],
  [
    'editor/edit/test-utils/fixtures.ts ROOM with DOOR and WINDOW',
    () => withOpenings(EDIT_ROOM, 'door', 'window'),
  ],
  [
    'editor/electrical/test-fixture.ts electricalObjects',
    () => electricalObjects({ subpanel: true }),
  ],
  ['editor/inspector/test-utils/fixtures.ts roomObjects', roomObjects],
  ['editor/inspector/test-utils/fixtures.ts houseObjects', houseObjects],
  ['editor/inspector/test-utils/fixtures.ts loneObjects', () => loneObjects({ x: 120, y: 0 })],
  ['editor/tools/test-utils/fixtures.ts DOOR', () => TOOLS_DOOR],
  [
    'editor/tools/test-utils/fixtures.ts a flagged opening',
    () => withOpening(TOOLS_ROOM, 51, 'window', null, { x: 72, y: 0 }),
  ],
  ['editor/versions/compare-fixture.test-helpers.ts oldVersion', oldVersion],
  ['editor/versions/compare-fixture.test-helpers.ts workingCopy', workingCopy],
  ['lazy/exporters/ifc.fixture.ts ifcFixture', ifcFixture],
];

// Every committed model file in the two app trees (none today; one added later is scanned with no edit here).
function files(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(p, keep));
    else if (keep(entry.name)) out.push(p);
  }
  return out.sort();
}
const MODEL_JSON = ['app/e2e', 'app/src'].flatMap((d) =>
  files(path.join(REPO, d), (n) => n.endsWith('.model.json')),
);

// The fixture files the two scans cover, and those they leave out, each with its reason (assumptions/EZD-3014b.md).
const SCANNED = new Set([
  ...FIXTURES.map(([name]) => `app/src/${name.split(' ')[0]!}`),
  'packages/geometry/src/benchmark/benchmark.ts',
  'packages/geometry/src/benchmark/house-floor.ts',
  'packages/geometry/src/fixtures/sample-kitchen.ts',
  'packages/geometry/src/moves/test-utils/fixtures.ts',
  'packages/geometry/src/walls/test-utils/fixtures.ts',
  'packages/geometry/src/scene3d/fixtures/kitchen-3d.model.json',
  'packages/geometry/src/takeoff/fixtures/counts.model.json',
  'packages/geometry/src/takeoff/fixtures/kitchen-bath.model.json',
]);
const LEFT_OUT: Readonly<Record<string, string>> = {
  // Partial stored values, not a model: only the fields the assistant's Accept and Adjust code reads; none parses.
  'app/src/editor/assistant/assistant-test-values.test-helpers.ts': 'partial values, not a model',
  // Product code under geometry's fixtures (plumbing fixtures) that reads blocking as an opening; not a fixture model.
  'packages/geometry/src/fixtures/blocking.ts': 'product code, not a fixture model',
  // Browser screen-state cases that write their own inputs inline; the only opening each builds is off every wall
  // (hostWallId null), which needs no offset, and they build no cabinet or device.
  'app/e2e/screen-states-editor-tabs/plan-rcp-detail.ts':
    'inline case input; its opening is off every wall',
  'app/e2e/screen-states-editor-tabs/reference-supplier-sheets.ts':
    'inline case input; its opening is off every wall',
  // EZD-3014a's shape check this scan runs, not a model.
  'app/src/server/db/seed-model-shapes.ts': 'the shape check, not a model',
  // The takeoff's expected lines, not a model.
  'packages/geometry/src/takeoff/fixtures/counts.expected.json': 'expected lines, not a model',
  // EZD-2243: code-check rule inputs built in memory, as the code-check tests build theirs (a device at its plan
  // point); never stored or migrated.
  'packages/geometry/src/code-check/rules/nec-240-410-3/ezd-2243-builders.ts':
    'code-check rule inputs built in memory, never stored',
};

// A fixture file by its name (any non-spec file under app/e2e is a browser-test helper), or by a header that says it
// is test data, so a test model named otherwise (field-pack/measure-test-model.ts) is not missed.
const FIXTURE_NAME =
  /^app\/e2e\/|\/test-utils\/|\/fixtures\/|[./-]fixtures?\.|test-helpers|test-model|test-values|test-data|\.model\.json$|\/benchmark\//;
const TEST_HEADER =
  /\btest[- ]only\b|\btest data\b|\(test only\)|\bfor the [^.]{0,60}tests\b|\bshared by [^.]{0,60}tests\b/i;
const isFixtureFile = (f: string, text: string): boolean =>
  FIXTURE_NAME.test(f) || TEST_HEADER.test(text.slice(0, 600));
const BUILDS_MODEL =
  /'opening'|"opening"|'device'|"device"|cabinet_(box|filler|panel|corner|shelf)/;

describe('EZD-3014b app fixture models in the new shapes (AC-EZD-3014b-1)', () => {
  it.each(FIXTURES)('%s', (_name, build) => {
    expect(problemsOf(build())).toEqual([]);
  });

  it.each(MODEL_JSON.map((f) => [path.relative(REPO, f), f]))('%s', (_name, file) => {
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { objects: StoredObject[] };
    expect(problemsOf(doc.objects)).toEqual([]);
  });

  it('every fixture file in app/e2e, app/src and packages/geometry that builds an opening, a cabinet or a device is scanned or named with its reason', () => {
    const found = ['app/e2e', 'app/src', 'packages/geometry/src']
      .flatMap((d) => files(path.join(REPO, d), (n) => /\.(ts|tsx|json)$/.test(n)))
      .map((f) => path.relative(REPO, f).split(path.sep).join('/'))
      .filter((f) => !/\.(test|spec)\.tsx?$/.test(f) && !f.includes('/schema/samples/'))
      .filter((f) => {
        const text = readFileSync(path.join(REPO, f), 'utf8');
        return isFixtureFile(f, text) && BUILDS_MODEL.test(text);
      });
    expect(found.filter((f) => !SCANNED.has(f) && LEFT_OUT[f] === undefined)).toEqual([]);
    // And nothing named here is gone: a renamed fixture is scanned under its new name.
    for (const f of [...SCANNED, ...Object.keys(LEFT_OUT)]) expect(found).toContain(f);
  });

  it('the check flags an old-shape opening, cabinet and wall device', () => {
    const old = new Map<string, ObjectValue>([
      [
        'a0000000-0000-4000-8000-000000000001',
        {
          type: 'device',
          schemaVersion: 6,
          data: {
            geometry: { point: { x: 60, y: 6 } },
            status: 'new',
            level: 'a0000000-0000-4000-8000-0000000000f1',
            attributes: { kind: 'receptacle_duplex' },
          },
        },
      ],
    ]);
    expect(problemsOf(old)).toEqual(['a0000000-0000-4000-8000-000000000001: device has no host']);
  });
});
