// EZD-666 (AC-EZD-666-1, -2; phase-58 EZD-666 "Plan symbol in fixture-symbol.ts (EZD-422): the outline with the letters
// MW or WO at the centre; an Over the range or Built-in microwave's outline is dashed (above), as the hood's. In the
// drawing list (EZD-238) on its status layer"; vault/build/assumptions/EZD-666.md Settled "Plan symbol"). Expected
// values worked by hand, never from the code:
// - a 30" x 26" range at (60, 13) facing down (axis +x) and a 30" x 16" Over the range microwave at the same centre:
//   the microwave's outline runs x 45 to 75, y 5 to 21. Dashed 3" on, 2" off (the hood's HOOD_DASH_IN, HOOD_GAP_IN):
//   each 30" side starts a dash at 0, 5, 10, 15, 20 and 25 (six 3" dashes), each 16" side at 0, 5, 10 and 15 (three
//   3" dashes and a last 1" one, 15 to 16): 2 x 6 + 2 x 4 = 20 lines, 18 of 3" and 2 of 1". MW at (60, 13).
// - a 30" x 24" wall oven at (200, 13): four solid sides 30, 24, 30, 24 and WO at (200, 13).
// - a Countertop microwave 30" x 16" at (60, 13): four solid sides 30, 16, 30, 16 and MW.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, Point } from '../schema';
import type { FixtureKind, MicrowaveMount } from '../schema/fixture';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const RANGE = '00000000-0000-4000-8000-000000000661';
const MW = '00000000-0000-4000-8000-000000000666';
const WO = '00000000-0000-4000-8000-000000000667';

type Extra = { mount?: MicrowaveMount | null; connection?: 'hardwired' | 'cord' | null };
const fixture = (
  id: string,
  kind: FixtureKind,
  width: number,
  depth: number,
  center: Point,
  extra: Extra = {},
  status: 'new' | 'existing' = 'new',
  axis: Point = { x: 1, y: 0 },
): ModelObject =>
  ({
    id,
    type: 'fixture',
    data: {
      geometry: { center, axis },
      status,
      level: F1,
      attributes: { kind, width, depth, ...extra },
    },
  }) as ModelObject;

const items = (objects: ModelObject[], id: string): DrawingItem[] =>
  buildDrawingList(
    { objects },
    { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
  ).items.filter((i) => i.objectId === id);
const lengths = (list: DrawingItem[]) =>
  list
    .flatMap((i) =>
      i.kind === 'line'
        ? [Math.round(Math.hypot(i.to.x - i.from.x, i.to.y - i.from.y) * 1000) / 1000]
        : [],
    )
    .sort((a, b) => a - b);
const texts = (list: DrawingItem[]) =>
  list.flatMap((i) => (i.kind === 'text' ? [{ text: i.text, at: i.at }] : []));

describe('EZD-666 AC-1 microwave over a range and wall oven in the drawing list', () => {
  const model = [
    fixture(RANGE, 'range', 30, 26, { x: 60, y: 13 }),
    fixture(MW, 'microwave', 30, 16, { x: 60, y: 13 }, { mount: 'over_range', connection: 'cord' }),
    fixture(WO, 'wall_oven', 30, 24, { x: 200, y: 13 }, { connection: 'hardwired' }),
  ];

  it('a New Over the range microwave over a range draws its outline dashed with MW, on the new layer', () => {
    const mine = items(model, MW);
    expect(lengths(mine)).toEqual([1, 1, ...Array<number>(18).fill(3)]);
    for (const i of mine) expect(i.layer).toBe('new');
    for (const i of mine) if (i.kind === 'line') expect(i.role).toBe('beyond');
    // Every dash lies on the outline x 45 to 75, y 5 to 21; the first along the back starts at its corner.
    for (const i of mine)
      if (i.kind === 'line')
        for (const p of [i.from, i.to]) {
          const onX = Math.abs(p.x - 45) < 1e-9 || Math.abs(p.x - 75) < 1e-9;
          const onY = Math.abs(p.y - 5) < 1e-9 || Math.abs(p.y - 21) < 1e-9;
          expect(onX || onY).toBe(true);
          expect(p.x >= 45 - 1e-9 && p.x <= 75 + 1e-9 && p.y >= 5 - 1e-9 && p.y <= 21 + 1e-9).toBe(
            true,
          );
        }
    expect(texts(mine)).toEqual([{ text: 'MW', at: { x: 60, y: 13 } }]);
    // The range under it still draws (outline and burners).
    expect(items(model, RANGE).length).toBeGreaterThan(0);
  });

  it('a New wall oven draws a solid outline with WO, on the new layer', () => {
    const mine = items(model, WO);
    expect(lengths(mine)).toEqual([24, 24, 30, 30]);
    for (const i of mine) expect(i.layer).toBe('new');
    expect(texts(mine)).toEqual([{ text: 'WO', at: { x: 200, y: 13 } }]);
  });

  it('a Built-in microwave is dashed too; an Existing one is on the existing layer', () => {
    const mine = items(
      [fixture(MW, 'microwave', 30, 16, { x: 60, y: 13 }, { mount: 'built_in' }, 'existing')],
      MW,
    );
    expect(lengths(mine)).toHaveLength(20);
    for (const i of mine) expect(i.layer).toBe('existing');
  });
});

describe('EZD-666 AC-2 a Countertop microwave draws solid', () => {
  it('Countertop and Drawer draw four solid sides with MW; so does one with no mount given', () => {
    for (const mount of ['countertop', 'drawer', null] as const) {
      const mine = items([fixture(MW, 'microwave', 30, 16, { x: 60, y: 13 }, { mount })], MW);
      expect(lengths(mine), String(mount)).toEqual([16, 16, 30, 30]);
      expect(texts(mine), String(mount)).toEqual([{ text: 'MW', at: { x: 60, y: 13 } }]);
    }
  });
});

describe('EZD-666 AC-3 the symbol turns with the fixture', () => {
  it('facing left (axis 0, -1) the dashed microwave outline runs x 52 to 68, y -2 to 28', () => {
    // Width 30 along y (13 +/- 15), depth 16 along x (60 +/- 8).
    const mine = items(
      [
        fixture(MW, 'microwave', 30, 16, { x: 60, y: 13 }, { mount: 'over_range' }, 'new', {
          x: 0,
          y: -1,
        }),
      ],
      MW,
    );
    expect(lengths(mine)).toHaveLength(20);
    const xs = mine.flatMap((i) => (i.kind === 'line' ? [i.from.x, i.to.x] : []));
    const ys = mine.flatMap((i) => (i.kind === 'line' ? [i.from.y, i.to.y] : []));
    expect(Math.min(...xs)).toBeCloseTo(52, 9);
    expect(Math.max(...xs)).toBeCloseTo(68, 9);
    expect(Math.min(...ys)).toBeCloseTo(-2, 9);
    expect(Math.max(...ys)).toBeCloseTo(28, 9);
  });
});
