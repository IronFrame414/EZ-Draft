// EZD-3011 (AC-EZD-3011-1, AC-EZD-3011-2; 2.5D build spec "Rooms and areas": "Open plans: a room boundary can be closed with a
// non-wall room line the user draws"; ticket: data { geometry: { start, end }, level }, no thickness, height or phase;
// a new type keeps the schema version). The committed sample is the room_line at the end of samples/v9.json.
import { describe, expect, it } from 'vitest';
import v1 from './samples/v1.json';
import v2 from './samples/v2.json';
import v3 from './samples/v3.json';
import v4 from './samples/v4.json';
import v5 from './samples/v5.json';
import v6 from './samples/v6.json';
import v7 from './samples/v7.json';
import v8 from './samples/v8.json';
import v9 from './samples/v9.json';
import {
  CURRENT_SCHEMA_VERSION,
  fileRefs,
  migrateStoredObject,
  OBJECT_TYPES,
  parseModelDocument,
  parseStoredObject,
  type StoredObject,
} from './index';

type Doc = { objects: StoredObject[] };
type Rec = Record<string, unknown>;
const sample = (): StoredObject => {
  const o = (v9 as unknown as Doc).objects.find((x) => x.type === 'room_line');
  if (o === undefined) throw new Error('v9.json has no room_line');
  return structuredClone(o);
};
const withData = (change: (d: Rec & { geometry: Rec }) => void): StoredObject => {
  const o = sample();
  change(o.data as Rec & { geometry: Rec });
  return o;
};
const ok = (o: StoredObject) => parseStoredObject(o).ok;

describe('EZD-3011 room line', () => {
  it('AC-EZD-3011-1 is a new object type', () => {
    expect(OBJECT_TYPES).toContain('room_line');
  });

  it('AC-EZD-3011-1 the committed sample parses and round-trips unchanged', () => {
    const stored = sample();
    const r = parseStoredObject(stored);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.object).toEqual({
      id: stored.id,
      type: 'room_line',
      data: {
        geometry: { start: { x: 0, y: 96 }, end: { x: 120, y: 96 } },
        level: '34234c39-7f4e-4f09-8b77-92e9c457f84b',
      },
    });
    const again = parseStoredObject({
      id: r.object.id,
      type: r.object.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: JSON.parse(JSON.stringify(r.object.data)),
    });
    expect(again).toEqual(r);
    expect(fileRefs(r.object)).toEqual([]);
  });

  it('AC-EZD-3011-1 one unknown attribute added is refused, at the top, in geometry and in a point', () => {
    expect(ok(withData((d) => (d.attributes = {})))).toBe(false);
    expect(ok(withData((d) => (d.thickness = 4.5)))).toBe(false);
    expect(ok(withData((d) => (d.height = 96)))).toBe(false);
    expect(ok(withData((d) => (d.status = 'new')))).toBe(false);
    expect(ok(withData((d) => (d.geometry.mid = { x: 60, y: 96 })))).toBe(false);
    expect(ok(withData((d) => ((d.geometry.start as Rec).z = 0)))).toBe(false);
  });

  it('AC-EZD-3011-1 is refused when start equals end; any other two ends save', () => {
    expect(ok(withData((d) => (d.geometry.end = { x: 0, y: 96 })))).toBe(false);
    expect(ok(withData((d) => (d.geometry.end = { x: 0, y: 96.0625 })))).toBe(true);
    expect(ok(withData((d) => (d.geometry.end = { x: 0.0625, y: 96 })))).toBe(true);
  });

  it('AC-EZD-3011-1 needs a start, an end and a level', () => {
    expect(ok(withData((d) => delete d.geometry.start))).toBe(false);
    expect(ok(withData((d) => delete d.geometry.end))).toBe(false);
    expect(ok(withData((d) => delete d.level))).toBe(false);
    expect(ok(withData((d) => (d.level = 'not-a-uuid')))).toBe(false);
    expect(ok(withData((d) => (d.geometry.end = { x: Number.NaN, y: 0 })))).toBe(false);
  });

  it('AC-EZD-3011-1 a document with the room line on a floor parses; on a missing floor it is refused', () => {
    expect(parseModelDocument(structuredClone(v9)).ok).toBe(true);
    const floor = (v9 as unknown as Doc).objects.find((o) => o.type === 'floor')!;
    const lost = withData((d) => (d.level = crypto.randomUUID()));
    expect(parseModelDocument({ objects: [floor, lost] })).toEqual({
      ok: false,
      issues: [{ id: lost.id, issue: 'level_not_found' }],
    });
  });

  it('AC-EZD-3011-2 the schema version is still 9 and every committed sample of every version still parses', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003 set 9; a new type keeps it
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    samples.forEach((doc, i) => {
      expect(doc.objects.length).toBeGreaterThan(0);
      for (const o of doc.objects) {
        expect(o.schema_version).toBe(i + 1);
        const migrated = migrateStoredObject(o);
        expect(migrated?.schema_version, `v${i + 1} ${o.id}`).toBe(9);
        expect(parseStoredObject(migrated as StoredObject).ok, `v${i + 1} ${o.type} ${o.id}`).toBe(
          true,
        );
      }
      expect(parseModelDocument(doc).ok, `v${i + 1} document`).toBe(true);
    });
  });
});
