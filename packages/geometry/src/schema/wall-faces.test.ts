// EZD-3122 (AC-EZD-3122-3, -4): the horizontal bands stored on a wall's faces. Bands whose tops do not rise, a top at
// or above the wall's height, and a band with an unknown field are refused; every committed sample still parses.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseModelDocument } from '.';
import { wallDataSchema } from './wall';

const B1 = '00000000-0000-4000-8000-0000000000c1';
const B2 = '00000000-0000-4000-8000-0000000000c2';
const B3 = '00000000-0000-4000-8000-0000000000c3';
const SEL = '00000000-0000-4000-8000-0000000000d1';

const wall = (faces?: unknown, height = 96) => ({
  geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
  status: 'existing',
  level: '00000000-0000-4000-8000-000000000900',
  attributes: {
    thickness: 4.5,
    thicknessSide: 'left',
    height,
    topCutToCeiling: false,
    bearing: false,
    layers: [{ material: 'stud', thickness: 4.5 }],
    ...(faces === undefined ? {} : { faces }),
  },
});

const band = (id: string, top: number | null, selectionId: string | null = null) => ({
  id,
  top,
  selectionId,
});
const ok = (faces?: unknown, height?: number) =>
  wallDataSchema.safeParse(wall(faces, height)).success;
const THREE = [band(B1, 36, SEL), band(B2, 48), band(B3, null)];

describe('EZD-3122 wall face bands', () => {
  it('absent faces, empty faces and rising bands ending with no top are valid', () => {
    expect(ok()).toBe(true);
    expect(ok({ left: [], right: [] })).toBe(true);
    expect(ok({ left: THREE, right: [] })).toBe(true);
    expect(ok({ left: [band(B1, null)], right: THREE })).toBe(true);
  });

  it('AC-EZD-3122-3: tops that do not rise are refused', () => {
    expect(ok({ left: [band(B1, 48), band(B2, 36), band(B3, null)], right: [] })).toBe(false);
    expect(ok({ left: [band(B1, 36), band(B2, 36), band(B3, null)], right: [] })).toBe(false);
    expect(ok({ left: [], right: [band(B1, 48), band(B2, 36), band(B3, null)] })).toBe(false);
  });

  it('AC-EZD-3122-3: a top at or above the wall height is refused', () => {
    expect(ok({ left: [band(B1, 96), band(B2, null)], right: [] })).toBe(false);
    expect(ok({ left: [band(B1, 100), band(B2, null)], right: [] })).toBe(false);
    expect(ok({ left: [band(B1, 95), band(B2, null)], right: [] })).toBe(true);
    // Lowering the wall below a band top is refused too.
    expect(ok({ left: THREE, right: [] }, 48)).toBe(false);
  });

  it('AC-EZD-3122-3: a band with an unknown field is refused, as is an unknown face', () => {
    expect(ok({ left: [{ ...band(B1, null), color: 'red' }], right: [] })).toBe(false);
    expect(ok({ left: [], right: [], inside: [] })).toBe(false);
  });

  it('the last band must have no top and only the last', () => {
    expect(ok({ left: [band(B1, 36), band(B2, 48)], right: [] })).toBe(false);
    expect(ok({ left: [band(B1, null), band(B2, 48), band(B3, null)], right: [] })).toBe(false);
    expect(ok({ left: [band(B1, 0), band(B2, null)], right: [] })).toBe(false);
  });

  it('AC-EZD-3122-4: the two faces of one wall hold separate bands', () => {
    const r = wallDataSchema.safeParse(
      wall({ left: THREE, right: [band(B1, 60), band(B2, null, SEL)] }),
    );
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.attributes.faces?.left.map((b) => b.top)).toEqual([36, 48, null]);
    expect(r.data.attributes.faces?.right.map((b) => b.top)).toEqual([60, null]);
  });

  it('AC-EZD-3122-4: every committed sample still parses', () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(9);
    for (const f of files) {
      const doc: unknown = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
      expect(parseModelDocument(doc).ok, f).toBe(true);
    }
  });
});
