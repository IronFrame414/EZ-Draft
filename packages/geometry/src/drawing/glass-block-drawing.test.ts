// EZD-652 (AC-EZD-652-4; phase-57 EZD-652 "Plan symbol: the wall or window drawn with a square grid hatch at 8 in., in
// the drawing list"). Expected points worked by hand: a wall along x from (0, 0), one 4 in. Glass block layer. The grid
// is square to the wall and measured from its start, so across a 48 in. wall the joints fall at x = 8, 16, 24, 32 and
// 40 (0 and 48 are its ends), each crossing the full 4 in. thickness; no line along the wall falls inside a 4 in. wall
// (its lines are 8 in. apart, at its face). A 32 in. glass block window centred at x = 120 fills x = 104 to 136, so its
// joints fall at x = 112, 120 and 128. Reload: the stored object parses back to the same data.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from './build';
import type { DrawingItem } from './types';
import { createOpeningData } from '../openings/opening';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type Point } from '../schema';
import type { WallObject } from '../walls/wall';

const LEVEL = 'c0000000-0000-4000-8000-000000000652';
const WALL = 'a0000000-0000-4000-8000-000000000652';
const WIN = 'b0000000-0000-4000-8000-000000000652';
const P = (x: number, y: number): Point => ({ x, y });

function wall(length: number, glass: boolean, status: 'new' | 'existing' = 'new'): WallObject {
  return {
    id: WALL,
    type: 'wall',
    data: {
      geometry: { start: P(0, 0), end: P(length, 0) },
      status,
      level: LEVEL,
      attributes: {
        thickness: 4,
        thicknessSide: 'right',
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: glass
          ? [{ material: 'glass_block', thickness: 4 }]
          : [
              { material: 'drywall', thickness: 0.5 },
              { material: 'stud', thickness: 3 },
              { material: 'drywall', thickness: 0.5 },
            ],
        glassBlockUnit: glass ? { unitType: 'standard', thickness: 3.875 } : undefined,
      },
    },
  } as WallObject;
}

function glassWindow(host: WallObject, infill: 'glass_block' | null): ModelObject {
  const data = createOpeningData({ kind: 'window', host, center: P(120, 0), status: 'new' });
  data.attributes.width = 32;
  data.attributes.infill = infill;
  data.attributes.glassBlockUnit = infill === null ? null : { unitType: 'thin', thickness: 3.125 };
  return { id: WIN, type: 'opening', data };
}

const view = { level: LEVEL, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 8 };
type Hatch = Extract<DrawingItem, { kind: 'hatch' }>;
const hatches = (objects: ModelObject[], id: string) =>
  buildDrawingList({ objects }, view).items.filter((i): i is Hatch => i.kind === 'hatch' && i.objectId === id);
const r = (n: number) => Math.round(n * 1e6) / 1e6;
const xs = (h: Hatch) => h.segments.map((s) => r(s.from.x)).sort((a, b) => a - b);

describe('EZD-652 glass block plan symbol (AC-EZD-652-4)', () => {
  it('a glass block wall draws one grid hatch over its body, on its status layer, joints every 8 in. from its start', () => {
    const [h, ...rest] = hatches([wall(48, true)], WALL);
    expect(rest).toEqual([]);
    expect(h).toMatchObject({ kind: 'hatch', layer: 'new', objectId: WALL });
    expect(xs(h!)).toEqual([8, 16, 24, 32, 40]);
    for (const s of h!.segments) {
      expect(r(s.from.x)).toBe(r(s.to.x));
      expect(Math.abs(s.from.y - s.to.y)).toBeCloseTo(4, 6);
    }
    const ys = h!.boundary.map((p) => r(p.y));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4, 6);
    const bx = h!.boundary.map((p) => r(p.x));
    expect([Math.min(...bx), Math.max(...bx)]).toEqual([0, 48]);
  });

  it('an Existing glass block wall is hatched on the existing layer', () => {
    expect(hatches([wall(48, true, 'existing')], WALL)[0]?.layer).toBe('existing');
  });

  it('a wall with no Glass block layer has no hatch', () => {
    expect(hatches([wall(48, false)], WALL)).toEqual([]);
  });

  it('a glass block window draws its grid hatch over its width, and the wall hatch stops at its gap', () => {
    const w = wall(240, true);
    const objects = [w, glassWindow(w, 'glass_block')];
    const [h] = hatches(objects, WIN);
    expect(h).toMatchObject({ kind: 'hatch', layer: 'new', objectId: WIN });
    expect(xs(h!)).toEqual([112, 120, 128]);
    const bx = h!.boundary.map((p) => r(p.x));
    expect([Math.min(...bx), Math.max(...bx)]).toEqual([104, 136]);
    // The wall's two pieces, 0 to 104 and 136 to 240.
    const wallHatches = hatches(objects, WALL);
    expect(wallHatches).toHaveLength(2);
    expect(wallHatches.flatMap(xs).filter((x) => x > 104 && x < 136)).toEqual([]);
    // The window keeps its own lines.
    const lines = buildDrawingList({ objects }, view).items.filter((i) => i.objectId === WIN && i.kind === 'line');
    expect(lines).toHaveLength(3);
  });

  it('a window with no infill has no hatch', () => {
    const w = wall(240, false);
    expect(hatches([w, glassWindow(w, null)], WIN)).toEqual([]);
  });

  it('a glass block wall and window survive reload (stored, parsed back the same)', () => {
    const w = wall(48, true);
    const win = glassWindow(wall(240, true), 'glass_block');
    for (const o of [w, win]) {
      const stored = JSON.parse(JSON.stringify({ id: o.id, type: o.type, schema_version: CURRENT_SCHEMA_VERSION, data: o.data }));
      const back = parseStoredObject(stored);
      expect(back.ok).toBe(true);
      if (!back.ok) continue;
      expect(back.object.data).toEqual(JSON.parse(JSON.stringify(o.data)));
      expect(hatches([back.object], o.id).length).toBe(o === w ? 1 : 0);
    }
  });
});
