// EZD-3129 AC-EZD-3129-1..3 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein
// direction"; "Image at true size; the user can place where it falls"; ticket "the slot value of EZD-3121 gains an
// optional placement { x, y } in inches, the offset of the slab image's corner from the surface's own origin").
// Expected values are the acceptance criteria's own numbers: a 126 in. x 63 in. slab on a 96 in. x 25 1/2 in. counter;
// a placement of x 10 in.; vertical turns the real width up the surface.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import v9 from '../schema/samples/v9.json';
import {
  CURRENT_SCHEMA_VERSION,
  parseModelDocument,
  parseStoredObject,
  slotPlacementValue,
  withMaterialSlot,
  withSlotPlacement,
  type StoredObject,
} from '../schema';
import { isSlabSelection, slabLayout, slabOffsetOf } from './slab-placement';

const SAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../schema/samples');
const SLAB_ID = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
const COUNTER = { width: 96, height: 25.5 };
const slab = (vein: 'horizontal' | 'vertical') => ({
  kind: 'stone_slab',
  data: { imagePath: null, width: 126, height: 63, vein },
});
const COLOR = { kind: 'color', data: { brand: null, code: null, hex: '#ffffff', sheen: null } };
const PRODUCT = {
  kind: 'product_image',
  data: { imagePath: null, width: 24, height: 24, productName: null, link: null },
};

type Rec = Record<string, unknown>;
const V9 = (v9 as unknown as { objects: StoredObject[] }).objects;
function counterPiece(id: string): StoredObject {
  const o = structuredClone(V9.find((x) => x.type === 'countertop_piece')!);
  return { ...o, id };
}
const attrsOf = (o: StoredObject) => (o.data as { attributes: Rec }).attributes;
const withMaterials = (o: StoredObject, materials: unknown): StoredObject => {
  const c = structuredClone(o);
  (c.data as { attributes: Rec }).attributes.materials = materials;
  return c;
};

describe('EZD-3129 AC-EZD-3129-1 a slab draws once at true size and a placement moves it', () => {
  it('126 x 63 on a 96 x 25 1/2 counter: one image at 126 x 63, unturned, no repeat, covering the counter', () => {
    const l = slabLayout(slab('horizontal'), undefined, COUNTER)!;
    expect(l.size).toEqual({ width: 126, height: 63 });
    expect(l.offset).toEqual({ x: 0, y: 0 });
    expect(l.quarterTurns).toBe(0);
    expect(l.repeats).toBe(false);
    // Less than one image across and up: the counter shows part of one slab, never a second copy.
    expect(l.span.across).toBeCloseTo(96 / 126, 10);
    expect(l.span.up).toBeCloseTo(25.5 / 63, 10);
    expect(l.span.across).toBeLessThan(1);
    expect(l.span.up).toBeLessThan(1);
    expect(l.covers).toBe(true);
  });

  it('a placement of x 10 moves the image 10 in. along the surface with its size unchanged', () => {
    const at0 = slabLayout(slab('horizontal'), { x: 0, y: 0 }, COUNTER)!;
    const at10 = slabLayout(slab('horizontal'), { x: 10, y: 0 }, COUNTER)!;
    expect(at10.offset).toEqual({ x: 10, y: 0 });
    expect(at10.offset.x - at0.offset.x).toBe(10);
    expect(at10.size).toEqual({ width: 126, height: 63 });
    expect(at10.quarterTurns).toBe(0);
    expect(at10.repeats).toBe(false);
  });
});

describe('EZD-3129 AC-EZD-3129-2 vein direction', () => {
  it('vertical turns the image a quarter turn so its real width (126) runs up the surface', () => {
    const l = slabLayout(slab('vertical'), undefined, COUNTER)!;
    expect(l.quarterTurns).toBe(1);
    expect(l.size).toEqual({ width: 63, height: 126 });
    expect(l.repeats).toBe(false);
  });

  it('horizontal leaves it unturned, its real width along the surface', () => {
    const l = slabLayout(slab('horizontal'), undefined, COUNTER)!;
    expect(l.quarterTurns).toBe(0);
    expect(l.size.width).toBe(126);
  });
});

describe('EZD-3129 AC-EZD-3129-3 the slot placement', () => {
  it('a slot with no placement reads as offset 0, 0', () => {
    expect(slabOffsetOf(slab('horizontal'), undefined)).toEqual({ x: 0, y: 0 });
    expect(slabOffsetOf(slab('horizontal'), null)).toEqual({ x: 0, y: 0 });
    expect(slotPlacementValue({ counter: { selectionId: SLAB_ID } }, 'counter')).toBeNull();
    expect(slotPlacementValue(undefined, 'counter')).toBeNull();
  });

  it('a placement on a slot whose selection is not a slab is ignored', () => {
    for (const s of [COLOR, PRODUCT, { kind: 'tile_plank', data: { width: 12, length: 24 } }]) {
      expect(slabOffsetOf(s, { x: 10, y: 4 }), s.kind).toEqual({ x: 0, y: 0 });
      expect(slabLayout(s, { x: 10, y: 4 }, COUNTER), s.kind).toBeNull();
      expect(isSlabSelection(s)).toBe(false);
    }
    expect(slabOffsetOf(null, { x: 10, y: 4 })).toEqual({ x: 0, y: 0 });
    // The same placement on a slab is read.
    expect(slabOffsetOf(slab('horizontal'), { x: 10, y: 4 })).toEqual({ x: 10, y: 4 });
  });

  it('two counters using one slab selection keep separate placements', () => {
    const a = withMaterials(counterPiece('11111111-1111-4111-8111-111111111111'), { counter: { selectionId: SLAB_ID } });
    const b = withMaterials(counterPiece('22222222-2222-4222-8222-222222222222'), { counter: { selectionId: SLAB_ID } });
    const a2 = { ...a, data: withSlotPlacement(a.data as { attributes: object }, 'counter', { x: 10, y: 0 }) };
    const b2 = { ...b, data: withSlotPlacement(b.data as { attributes: object }, 'counter', { x: -15, y: 2 }) };
    for (const o of [a2, b2]) expect(parseStoredObject(o as StoredObject).ok).toBe(true);
    const ma = attrsOf(a2 as StoredObject).materials as never;
    const mb = attrsOf(b2 as StoredObject).materials as never;
    expect(slotPlacementValue(ma, 'counter')).toEqual({ x: 10, y: 0 });
    expect(slotPlacementValue(mb, 'counter')).toEqual({ x: -15, y: 2 });
    expect(slabLayout(slab('horizontal'), slotPlacementValue(ma, 'counter'), COUNTER)!.offset).toEqual({ x: 10, y: 0 });
    expect(slabLayout(slab('horizontal'), slotPlacementValue(mb, 'counter'), COUNTER)!.offset).toEqual({ x: -15, y: 2 });
    // The first counter is untouched by the second's placement.
    expect(attrsOf(a).materials).toEqual({ counter: { selectionId: SLAB_ID } });
  });

  it('the placement is stored on the slot value; other keys, missing or non-finite numbers are refused', () => {
    const piece = counterPiece('33333333-3333-4333-8333-333333333333');
    const ok = (placement: unknown) =>
      parseStoredObject(withMaterials(piece, { counter: { selectionId: SLAB_ID, placement } })).ok;
    expect(ok({ x: 10, y: 0 })).toBe(true);
    expect(ok({ x: -12.5, y: 3.0625 })).toBe(true);
    expect(ok({ x: 10 })).toBe(false);
    expect(ok({ x: 10, y: 0, z: 1 })).toBe(false);
    expect(ok({ x: '10', y: 0 })).toBe(false);
    expect(ok({ x: Number.POSITIVE_INFINITY, y: 0 })).toBe(false);
    expect(ok({ x: Number.NaN, y: 0 })).toBe(false);
    expect(ok(null)).toBe(false);
  });

  it('choosing another selection keeps the placement; Clear removes it with the slot; withSlotPlacement(null) drops it', () => {
    const OTHER = '9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f';
    const placed = { attributes: { materials: { counter: { selectionId: SLAB_ID, placement: { x: 10, y: 0 } } } } };
    expect(withMaterialSlot(placed, 'counter', OTHER).attributes).toEqual({
      materials: { counter: { selectionId: OTHER, placement: { x: 10, y: 0 } } },
    });
    expect(withMaterialSlot(placed, 'counter', null).attributes).toEqual({});
    expect(withSlotPlacement(placed, 'counter', null).attributes).toEqual({
      materials: { counter: { selectionId: SLAB_ID } },
    });
    // An empty slot takes no placement.
    const empty = { attributes: {} };
    expect(withSlotPlacement(empty, 'counter', { x: 1, y: 1 })).toBe(empty);
  });

  it('every committed sample still parses and the schema version is unchanged', () => {
    const files = readdirSync(SAMPLES).filter((f) => /^v\d+\.json$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(9);
    for (const f of files) {
      const doc = JSON.parse(readFileSync(path.join(SAMPLES, f), 'utf8')) as unknown;
      expect(parseModelDocument(doc).ok, f).toBe(true);
    }
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
