// EZD-3076 (spec "Sheets and export" row A1 "new walls hatched"; AC-EZD-3076-2; vault/build/assumptions/EZD-3076.md):
// the new-wall hatch on A-2. Expected counts are worked by hand: a 120" x 4 1/2" wall along +x, hatched at 45 degrees
// every 3". A hatch line is the set of points whose (y - x) / sqrt 2 is a multiple of 3; over the wall's corners that
// value runs from -120 / sqrt 2 = -84.85 to 4.5 / sqrt 2 = 3.18, so the multiples -28 x 3 to 1 x 3 cross it: 30 lines,
// each one segment through the rectangle.
import { describe, expect, it } from 'vitest';
import type { StoredObject } from '../schema';
import { hatchSegments } from './hatch';
import { NEW_WALL_HATCH, newWallHatch } from './sheet-layers';
import type { DrawingItem, DrawingList } from './types';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const NEW_WALL = id(1);
const OLD_WALL = id(2);
const CABINET = id(3);
const objects: StoredObject[] = [
  { id: NEW_WALL, type: 'wall', schema_version: 1, data: { status: 'new' } },
  { id: OLD_WALL, type: 'wall', schema_version: 1, data: { status: 'existing' } },
  { id: CABINET, type: 'cabinet_box', schema_version: 1, data: { status: 'new' } },
];
const RECT = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 4.5 },
  { x: 0, y: 4.5 },
];
const fill = (objectId: string, layer: DrawingItem['layer']): DrawingItem => ({
  kind: 'fill',
  layer,
  objectId,
  points: RECT.map((p) => ({ ...p })),
});
const list = (items: DrawingItem[]): DrawingList => ({ level: id(9), items, omitted: [] });

describe('EZD-3076 newWallHatch', () => {
  it('hatches a New wall at 45 degrees every 3", right after its fill, on its layer', () => {
    expect(NEW_WALL_HATCH).toEqual({ angleDeg: 45, spacingIn: 3 });
    const out = newWallHatch(list([fill(NEW_WALL, 'new')]), objects);
    expect(out.items).toHaveLength(2);
    const hatch = out.items[1]!;
    expect(hatch).toMatchObject({ kind: 'hatch', role: 'beyond', layer: 'new', objectId: NEW_WALL, boundary: RECT });
    if (hatch.kind !== 'hatch') throw new Error('hatch');
    expect(hatch.segments).toHaveLength(30);
    expect(hatch.segments).toEqual(hatchSegments(RECT, 45, 3));
    expect(hatch.pen).toBeUndefined();
  });

  it('leaves an existing wall, a New cabinet outline and every other item without hatch', () => {
    const items: DrawingItem[] = [
      fill(OLD_WALL, 'existing'),
      fill(CABINET, 'new'),
      { kind: 'line', role: 'cut', layer: 'new', objectId: NEW_WALL, from: { x: 0, y: 0 }, to: { x: 120, y: 0 } },
    ];
    const input = list(items);
    const out = newWallHatch(input, objects);
    expect(out.items).toEqual(items);
    expect(out.items.some((i) => i.kind === 'hatch')).toBe(false);
    expect(input.items).toHaveLength(3);
  });

  it('keeps the gray pen of a fill it hatches', () => {
    const out = newWallHatch(list([{ ...fill(NEW_WALL, 'new'), pen: 'gray' }]), objects);
    expect(out.items[1]?.pen).toBe('gray');
  });
});
