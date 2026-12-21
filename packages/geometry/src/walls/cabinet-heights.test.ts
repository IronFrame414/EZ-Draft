// EZD-3004 (2.5D build spec "Model data > Wall": cabinetHeights.base default 34 1/2, cabinetHeights.wallTop default
// 84; audit "Decisions after the audit"): a wall's optional cabinet heights, read through wallCabinetHeights. The
// field is optional under schema version 9, so every committed sample still parses and the version stays.
import { describe, expect, test } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  parseModelDocument,
  parseStoredObject,
  type WallData,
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
import { createWallData, wallCabinetHeights } from './wall';

type Obj = {
  id: string;
  type: string;
  schema_version: number;
  data: { attributes: Record<string, unknown> };
};
type Doc = { objects: Obj[] };

const sampleWall = (): Obj =>
  structuredClone((v9 as unknown as Doc).objects.find((o) => o.type === 'wall')!);
const withHeights = (o: Obj, cabinetHeights: unknown): Obj => ({
  ...o,
  data: { ...o.data, attributes: { ...o.data.attributes, cabinetHeights } },
});

describe('EZD-3004 wall cabinet heights', () => {
  test('AC-EZD-3004-1: { base: 36, wallTop: 90 } parses and round-trips', () => {
    const wall = withHeights(sampleWall(), { base: 36, wallTop: 90 });
    const r = parseStoredObject(wall);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const attrs = (r.object.data as WallData).attributes;
    expect(attrs.cabinetHeights).toEqual({ base: 36, wallTop: 90 });
    const again = parseStoredObject(
      JSON.parse(JSON.stringify({ ...r.object, schema_version: CURRENT_SCHEMA_VERSION })),
    );
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.object).toEqual(r.object);
  });

  test('AC-EZD-3004-1: an unknown key, a zero or a negative value is refused', () => {
    const wall = sampleWall();
    for (const bad of [
      { base: 36, wallTop: 90, depth: 24 },
      { base: 0, wallTop: 90 },
      { base: 36, wallTop: 0 },
      { base: -1, wallTop: 90 },
      { base: 36, wallTop: -84 },
    ])
      expect(parseStoredObject(withHeights(wall, bad)).ok, JSON.stringify(bad)).toBe(false);
  });

  test('AC-EZD-3004-2: no cabinetHeights reads as 34 1/2 and 84; stored values read as stored', () => {
    const plain = sampleWall();
    expect(plain.data.attributes.cabinetHeights).toBeUndefined();
    const parsed = parseStoredObject(plain);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const data = parsed.object.data as WallData;
    expect(wallCabinetHeights(data)).toEqual({ base: 34.5, wallTop: 84 });
    expect(wallCabinetHeights({ data })).toEqual({ base: 34.5, wallTop: 84 });
    const stored: WallData = {
      ...data,
      attributes: { ...data.attributes, cabinetHeights: { base: 36, wallTop: 90 } },
    };
    expect(wallCabinetHeights(stored)).toEqual({ base: 36, wallTop: 90 });
    expect(wallCabinetHeights({ data: stored })).toEqual({ base: 36, wallTop: 90 });
  });

  test('createWallData does not write cabinetHeights; the new wall reads the defaults', () => {
    const r = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level: 'L1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect('cabinetHeights' in r.data.attributes).toBe(false);
    expect(wallCabinetHeights(r.data)).toEqual({ base: 34.5, wallTop: 84 });
  });

  test('AC-EZD-3004-3: every committed sample still parses and the version is still 9', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // set by EZD-3003; this ticket adds no step
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    samples.forEach((doc, i) => {
      expect(doc.objects.length).toBeGreaterThan(0);
      for (const o of doc.objects) {
        expect(o.schema_version).toBe(i + 1);
        expect(parseStoredObject(o).ok, `v${i + 1} ${o.type} ${o.id}`).toBe(true);
      }
      expect(parseModelDocument(doc).ok, `v${i + 1} document`).toBe(true);
    });
  });
});
