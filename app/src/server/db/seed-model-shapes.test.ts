// EZD-3014a (AC-EZD-3014a-1, AC-EZD-3014a-2): the seed-shape check and the seed files. Expected values: the 2.5D build
// spec "Storage" and audit decision 8 (seeded projects are rebuilt in the new shapes, stored at the current version);
// EZD-3005 (a hosted opening carries an offset), EZD-3006/3007 (a cabinet in a run carries a host and an offset),
// EZD-3008 (a wall device carries a host, offset and height). Fixtures are objects of the committed v9 sample.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type StoredObject } from '@ezdraft/geometry';
import { seedModelShapeProblems } from './seed-model-shapes';

const REPO = resolve(__dirname, '../../../..');
const SAMPLES = resolve(REPO, 'packages/geometry/src/schema/samples');
const sample = (v: number): StoredObject[] =>
  (JSON.parse(readFileSync(resolve(SAMPLES, `v${v}.json`), 'utf8')) as { objects: StoredObject[] }).objects;
const v9 = sample(9);
const byId = (id: string): StoredObject => {
  const o = v9.find((x) => x.id === id);
  if (o === undefined) throw new Error(`v9 sample has no ${id}`);
  return JSON.parse(JSON.stringify(o)) as StoredObject;
};
const geom = (o: StoredObject) => (o.data as { geometry: Record<string, unknown> }).geometry;

describe('EZD-3014a seed model shapes', () => {
  it('AC-EZD-3014a-1: a floor stored at version 9 passes; the same floor stored at version 1 is named', () => {
    const floor = byId('34234c39-7f4e-4f09-8b77-92e9c457f84b');
    expect(seedModelShapeProblems(floor)).toEqual([]);
    const old: StoredObject = { ...floor, schema_version: 1, data: { name: 'Floor 1', order: 1 } };
    expect(seedModelShapeProblems(old)).toEqual([`${floor.id}: stored at version 1, not 9`]);
  });

  it('AC-EZD-3014a-1: a hosted opening passes with an offset and is named without one', () => {
    const withOffset = byId('6a44e644-0009-4e00-8a00-000000003005');
    expect(seedModelShapeProblems(withOffset)).toEqual([]);
    const without = byId('05339e81-17bb-4a72-a80a-f0dba166d978');
    expect(geom(without).hostWallId).not.toBeNull();
    expect(seedModelShapeProblems(without)).toEqual([`${without.id}: hosted opening has no offset`]);
  });

  it('AC-EZD-3014a-1: a run cabinet passes with a host and offset and is named without them', () => {
    const box = byId('c4b1e0a2-0d1f-4c55-9a51-7d0e2a3b4c02');
    expect(seedModelShapeProblems(box)).toEqual([`${box.id}: cabinet has no host and offset`]);
    const wallHosted: StoredObject = {
      ...box,
      data: {
        ...(box.data as object),
        geometry: { host: { kind: 'wall', wallId: 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45', side: 'left' }, offset: 0 },
      },
    };
    expect(seedModelShapeProblems(wallHosted)).toEqual([]);
    const islandHosted: StoredObject = {
      ...box,
      data: {
        ...(box.data as object),
        geometry: { host: { kind: 'run', runId: 'c4b1e0a2-0d1f-4c55-9a51-7d0e2a3b4c01' }, offset: 30 },
      },
    };
    expect(seedModelShapeProblems(islandHosted)).toEqual([]);
  });

  it('AC-EZD-3014a-1: a wall device passes with its host, offset and height; a device with no host is named', () => {
    expect(seedModelShapeProblems(byId('6a3009e0-0001-4e00-8a00-000000000001'))).toEqual([]);
    expect(seedModelShapeProblems(byId('6a3009e0-0005-4e00-8a00-000000000005'))).toEqual([]);
    const free = byId('5a1b2c3d-0009-4e00-8a00-000000000009');
    expect(seedModelShapeProblems(free)).toEqual([`${free.id}: device has no host`]);
  });

  it('AC-EZD-3014a-1: an object that does not parse is named', () => {
    const floor = byId('34234c39-7f4e-4f09-8b77-92e9c457f84b');
    const bad: StoredObject = { ...floor, data: { name: '', order: 1, heightToNext: null } };
    expect(seedModelShapeProblems(bad)).toEqual([`${floor.id}: does not parse`]);
  });

  it('AC-EZD-3014a-1: the seed and bootstrap files write no model objects except the seeded floors at version 9', () => {
    const seed = readFileSync(resolve(REPO, 'supabase/seed.sql'), 'utf8');
    const bootstrap = readFileSync(resolve(REPO, 'supabase/bootstrap/tenant-1.sql'), 'utf8');
    for (const sql of [seed, bootstrap]) {
      expect(sql).not.toMatch(/insert\s+into\s+public\.model_(object|version)\b/i);
    }
    // Bootstrap makes no project, so the first-floor trigger writes no model object there.
    expect(bootstrap).not.toMatch(/insert\s+into\s+public\.project\b/i);
    // The seed stores each seeded floor at version 9 in the v9 sample's floor shape.
    const update = /update public\.model_object\s+set schema_version = (\d+), data = '([^']+)'::jsonb\s+where type = 'floor' and schema_version = 1;/.exec(seed);
    expect(update).not.toBeNull();
    expect(Number(update?.[1])).toBe(CURRENT_SCHEMA_VERSION);
    const floor: StoredObject = {
      id: '00000000-0000-4000-8000-000000000001',
      type: 'floor',
      schema_version: Number(update?.[1]),
      data: JSON.parse(update?.[2] ?? 'null'),
    };
    expect(floor.data).toEqual({ name: 'Floor 1', order: 1, heightToNext: null });
    expect(seedModelShapeProblems(floor)).toEqual([]);
  });

  it('AC-EZD-3014a-2: every committed sample of versions 1 to 8 still parses', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
    for (let v = 1; v <= 8; v++) {
      const objects = sample(v);
      expect(objects.length).toBeGreaterThan(0);
      for (const obj of objects) {
        expect(obj.schema_version, `v${v} ${obj.id}`).toBe(v);
        expect(parseStoredObject(obj).ok, `v${v} ${obj.id}`).toBe(true);
      }
    }
  });
});
