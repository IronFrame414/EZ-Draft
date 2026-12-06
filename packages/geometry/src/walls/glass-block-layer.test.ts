// EZD-652 (phase-57 EZD-652 "Glass block as a wall layer material in the wall inspector's layers (a glass block wall or
// panel)"; samples/v7.json glass block wall, one Glass block layer; vault/build/assumptions/EZD-652.md): the layer rows
// make a glass block wall, so the only stud layer may become Glass block; any other material still needs the stud.
import { describe, expect, it } from 'vitest';
import { wallDataSchema } from '../schema';
import { setWallLayer, setWallThickness } from './edit';
import { deepFreeze, roomWalls } from './test-utils/fixtures';
import type { WallObject } from './wall';

const w1 = (): WallObject => deepFreeze(roomWalls(144, 120)[0]!);

describe('EZD-652 a glass block wall from the layer rows', () => {
  it('the only stud layer becomes Glass block; the wall is valid and its thickness is its layers', () => {
    const studAt = w1().data.attributes.layers.findIndex((l) => l.material === 'stud');
    const r = setWallLayer(w1(), studAt, { material: 'glass_block', thickness: 3.875 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.wall.data.attributes.layers[studAt]).toEqual({ material: 'glass_block', thickness: 3.875 });
    const sum = r.wall.data.attributes.layers.reduce((s, l) => s + l.thickness, 0);
    expect(r.wall.data.attributes.thickness).toBeCloseTo(sum, 9);
    expect(wallDataSchema.safeParse(r.wall.data).success).toBe(true);
  });

  it('any other material in place of the only stud is still refused', () => {
    const studAt = w1().data.attributes.layers.findIndex((l) => l.material === 'stud');
    expect(setWallLayer(w1(), studAt, { material: 'drywall', thickness: 3.5 })).toEqual({ ok: false, reason: 'only_stud' });
  });

  it('a wall with no stud left refuses a typed thickness (its layers are typed one by one)', () => {
    const studAt = w1().data.attributes.layers.findIndex((l) => l.material === 'stud');
    const r = setWallLayer(w1(), studAt, { material: 'glass_block', thickness: 3.875 });
    if (!r.ok) throw new Error(r.reason);
    expect(setWallThickness(r.wall, 6)).toEqual({ ok: false, reason: 'no_stud' });
  });
});
