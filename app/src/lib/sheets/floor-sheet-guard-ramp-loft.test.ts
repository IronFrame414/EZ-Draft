// EZD-647 (AC-EZD-647-1, -2, -3; phase-57 EZD-647 "Plan symbols in the drawing list"; the drawing list feeds the floor
// plan sheet and the PDF through workers/sheet-job.ts viewportDrawingList and sheetSvg, as floor-sheet-stair.test.ts).
// At quarter-inch scale one model inch is 1/48 paper inch. Worked by hand:
// - a guard (0, 0) to (48, 0): its line is 48/48 = 1" long on paper, with 3 ticks (at 12, 24 and 36), each 6/48 =
//   0.125" long;
// - a ramp 36" x 72" with 6" rise reads 1:12;
// - a loft 120" x 72" (60 SF) draws dashed (the hidden role's dash) and reads LOFT · 60 SF.
import {
  CURRENT_SCHEMA_VERSION,
  QUARTER_INCH_SCALE,
  sheetSvg,
  type StoredObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { viewportDrawingList } from '../../workers/sheet-job';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const ROOM = '00000000-0000-4000-8000-0000000000aa';
const GUARD = '00000000-0000-4000-8000-000000000647';
const RAMP = '00000000-0000-4000-8000-000000000648';
const LOFT = '00000000-0000-4000-8000-000000000649';
const p = (x: number, y: number) => ({ x, y });

const stored: StoredObject[] = [
  {
    id: F1,
    type: 'floor',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { name: 'Floor 1', order: 1 },
  },
  {
    id: GUARD,
    type: 'guard',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { points: [p(0, 0), p(48, 0)] },
      status: 'new',
      level: F1,
      attributes: {
        height: 36,
        infill: 'balusters',
        largestOpening: null,
        dropHeight: null,
        existingSound: null,
      },
    },
  },
  {
    id: RAMP,
    type: 'ramp',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: [p(100, 0), p(136, 0), p(136, 72), p(100, 72)] },
      status: 'new',
      level: F1,
      attributes: {
        width: 36,
        rise: 6,
        run: 72,
        servesEgressDoor: false,
        handrails: 'none',
        handrailHeight: null,
        topLanding: 36,
        bottomLanding: 36,
      },
    },
  },
  {
    id: LOFT,
    type: 'loft',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary: [p(200, 0), p(320, 0), p(320, 72), p(200, 72)] },
      status: 'new',
      level: F1,
      attributes: {
        roomId: ROOM,
        clearHeightAbove: 84,
        clearHeightBelow: 84,
        access: 'stair',
        sleepingLoft: false,
      },
    },
  },
];

const AREA = { x: 1, y: 1, width: 20, height: 10 };

const linesOf = (markup: string, id: string) =>
  [...markup.matchAll(/<line ([^>]*)\/>/g)]
    .map((m) => m[1]!)
    .filter((a) => a.includes(`data-object-id="${id}"`))
    .map((a) => {
      const n = (k: string) => Number(new RegExp(`${k}="([^"]+)"`).exec(a)![1]);
      return { attrs: a, len: Math.hypot(n('x2') - n('x1'), n('y2') - n('y1')) };
    });

describe('EZD-647 guard, ramp and loft on the floor plan sheet', () => {
  it('the sheet SVG of their floor draws the guard with ticks, the ramp with 1:12 and the loft dashed with its label', () => {
    const { markup, shown } = sheetSvg(viewportDrawingList(stored, F1, 'proposed'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(shown).toEqual(expect.arrayContaining([GUARD, RAMP, LOFT]));
    const guard = linesOf(markup, GUARD);
    expect(guard.filter((l) => Math.abs(l.len - 1) < 1e-3)).toHaveLength(1);
    expect(guard.filter((l) => Math.abs(l.len - 0.125) < 1e-3)).toHaveLength(3);
    expect(markup).toMatch(new RegExp(`<text [^>]*data-object-id="${RAMP}"[^>]*>1:12</text>`));
    const loft = linesOf(markup, LOFT);
    expect(loft).toHaveLength(4);
    expect(loft.every((l) => l.attrs.includes('stroke-dasharray'))).toBe(true);
    expect(markup).toMatch(
      new RegExp(`<text [^>]*data-object-id="${LOFT}"[^>]*>LOFT · 60 SF</text>`),
    );
  });
});
