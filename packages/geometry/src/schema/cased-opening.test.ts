// EZD-3005 (AC-EZD-3005-3, AC-EZD-3005-4; 2.5D build spec "Model data > Opening": kinds door, window, cased opening;
// audit decision row 8 "Only test data"): a cased opening has no leaf, no swing or hand and a sill of 0, draws as the
// wall gap with no arc and takes its span on the wall; every earlier stored sample still parses and an opening with
// no host wall has offset null.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing';
import { doorSymbol } from '../openings/door-symbol';
import { openingHostUpdates } from '../openings/hosting';
import { createOpeningData, flipHand, flipSwing, type OpeningObject } from '../openings/opening';
import { openingPreview } from '../openings/placement';
import { deepFreeze, ID, LEVEL_1, roomWalls } from '../walls/test-utils/fixtures';
import {
  CURRENT_SCHEMA_VERSION,
  migrateStoredObject,
  openingDataSchema,
  parseStoredObject,
  type OpeningData,
  type StoredObject,
} from './index';
import v1 from './samples/v1.json';
import v2 from './samples/v2.json';
import v3 from './samples/v3.json';
import v4 from './samples/v4.json';
import v5 from './samples/v5.json';
import v6 from './samples/v6.json';
import v7 from './samples/v7.json';
import v8 from './samples/v8.json';
import v9 from './samples/v9.json';

type Doc = { objects: StoredObject[] };
const SAMPLES = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
const P = (x: number, y: number) => ({ x, y });
const CASED = '00000000-0000-4000-8000-000000003005';

const casedSample = (): StoredObject =>
  (v9 as unknown as Doc).objects.find(
    (o) => o.type === 'opening' && (o.data as OpeningData).attributes.kind === 'cased_opening',
  )!;

const withAttributes = (a: Partial<OpeningData['attributes']>): unknown => {
  const d = structuredClone(casedSample().data) as OpeningData;
  return { ...d, attributes: { ...d.attributes, ...a } };
};

describe('EZD-3005 the cased opening kind', () => {
  it('AC-EZD-3005-3 parses its committed sample; refused with a swing, a hand or a sill', () => {
    const s = casedSample();
    expect(s).toBeDefined();
    expect(parseStoredObject(s).ok).toBe(true);
    expect(openingDataSchema.safeParse(withAttributes({})).success).toBe(true);
    expect(openingDataSchema.safeParse(withAttributes({ swing: 'left' })).success).toBe(false);
    expect(openingDataSchema.safeParse(withAttributes({ hand: 'right' })).success).toBe(false);
    expect(openingDataSchema.safeParse(withAttributes({ sillHeight: 6 })).success).toBe(false);
  });

  it('AC-EZD-3005-3 a new cased opening has no swing, no hand and sill 0; no flips, no door symbol', () => {
    const [w1] = roomWalls(144, 120);
    const data = createOpeningData({ kind: 'cased_opening', host: w1!, center: P(72, 0) });
    expect(data.attributes.swing).toBeNull();
    expect(data.attributes.hand).toBeNull();
    expect(data.attributes.sillHeight).toBe(0);
    expect(openingDataSchema.safeParse(data).success).toBe(true);
    const o: OpeningObject = { id: ID.D1, type: 'opening', data };
    expect(flipSwing(o)).toBeNull();
    expect(flipHand(o)).toBeNull();
    expect(doorSymbol(o, w1!)).toBeNull();
  });

  it('AC-EZD-3005-3 draws with no door arc; a door in the same spot has one', () => {
    const walls = roomWalls(144, 120);
    const view = { level: LEVEL_1, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 8 };
    const at = (kind: 'cased_opening' | 'door') => {
      const data = createOpeningData({ kind, host: walls[0]!, center: P(72, 0) });
      const list = buildDrawingList({ objects: [...walls, { id: ID.D1, type: 'opening', data }] }, view);
      return list.items.filter((i) => i.objectId === ID.D1);
    };
    expect(at('cased_opening').filter((i) => i.kind === 'arc')).toEqual([]);
    expect(at('door').filter((i) => i.kind === 'arc').length).toBeGreaterThan(0);
  });

  it('AC-EZD-3005-3 counts as an opening for overlap: a door cannot be placed over it', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    const cased: OpeningObject = deepFreeze({
      id: CASED,
      type: 'opening',
      data: createOpeningData({ kind: 'cased_opening', host: walls[0]!, center: P(72, 0) }),
    });
    const r = openingPreview({
      kind: 'door',
      host: walls[0]!,
      walls,
      openings: [cased],
      point: P(72, 0),
      width: 36,
      flipped: false,
    });
    expect(r).toEqual({ ok: false, reason: 'overlap' });
  });

  it('AC-EZD-3005-4 every committed sample of every version still parses', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
    for (const [n, doc] of SAMPLES.entries()) {
      for (const obj of doc.objects) {
        const migrated = migrateStoredObject(obj);
        expect(migrated, `v${n + 1} ${obj.id}`).not.toBeNull();
        expect(parseStoredObject(migrated as StoredObject).ok, `v${n + 1} ${obj.id}`).toBe(true);
      }
    }
  });

  it('AC-EZD-3005-4 an opening with no host wall has offset null', () => {
    const walls = deepFreeze(roomWalls(144, 120));
    const d: OpeningObject = deepFreeze({
      id: ID.D1,
      type: 'opening',
      data: createOpeningData({ kind: 'door', host: walls[0]!, center: P(72, 0) }),
    });
    expect(d.data.geometry.offset).toBe(72);
    // W1 deleted: the door is off every wall, where it stood, with no offset.
    const [off] = openingHostUpdates({
      level: LEVEL_1,
      walls: walls.slice(1),
      previousWalls: walls,
      openings: [d],
    });
    expect(off!.data.geometry).toEqual({ center: P(72, 0), hostWallId: null, axis: { x: 1, y: 0 }, offset: null });
    expect(openingDataSchema.safeParse(off!.data).success).toBe(true);
    // An absent offset (stored before EZD-3005) parses.
    const g = off!.data.geometry;
    const legacy = { center: g.center, hostWallId: g.hostWallId, axis: g.axis };
    expect(openingDataSchema.safeParse({ ...off!.data, geometry: legacy }).success).toBe(true);
  });
});
