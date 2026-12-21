// EZD-3010 AC-EZD-3010-4: the ceiling record is read from what is stored today, so every committed sample of every
// earlier schema version still parses and CURRENT_SCHEMA_VERSION stays at 9 (set by EZD-3003; this ticket adds no
// step).
import { describe, expect, test } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  parseModelDocument,
  parseStoredObject,
  type ModelObject,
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
import { roomCeilingRecord } from './record';

type Doc = { objects: { id: string; type: string; schema_version: number; data: unknown }[] };

describe('EZD-3010 ceiling record keeps the stored shapes', () => {
  test('AC-EZD-3010-4: every committed sample still parses and the version is still 9', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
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

  test('every room of the current sample has a record of one of the four kinds', () => {
    const objects = (v9 as unknown as Doc).objects as unknown as ModelObject[];
    const rooms = objects.filter(
      (o): o is Extract<ModelObject, { type: 'room' }> => o.type === 'room',
    );
    expect(rooms.length).toBeGreaterThan(0);
    for (const r of rooms) {
      const rec = roomCeilingRecord(r, objects);
      expect(rec.roomId).toBe(r.id);
      expect(['flat', 'soffit', 'tray', 'vaulted']).toContain(rec.kind);
      expect(rec.height).toBeGreaterThan(0);
    }
  });
});
