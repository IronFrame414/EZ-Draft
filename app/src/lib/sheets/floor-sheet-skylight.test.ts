// EZD-649 (AC-EZD-649-1; vault/build/assumptions/EZD-649.md Settled "RCP sheet optional": the skylight draws on the plan
// as well as the RCP, so it prints even when the Reflected ceiling plan box is off). The drawing list feeds the floor
// plan sheet through workers/sheet-job.ts viewportDrawingList and the RCP sheet (A6.0) through lazy/rcp-sheet
// rcpViewportDrawingList, as floor-sheet-guard-ramp-loft.test.ts. Worked by hand at quarter-inch scale (one model inch
// is 1/48 paper inch): a 24" x 48" skylight has sides of 0.5" and 1" and diagonals of hypot(0.5, 1) = 1.1180".
import { CURRENT_SCHEMA_VERSION, QUARTER_INCH_SCALE, sheetSvg, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { rcpViewportDrawingList } from '../../lazy/rcp-sheet';
import { viewportDrawingList } from '../../workers/sheet-job';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const SKY = '00000000-0000-4000-8000-000000000649';

const stored: StoredObject[] = [
  { id: F1, type: 'floor', schema_version: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } },
  {
    id: SKY,
    type: 'skylight',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'skylight',
        width: 24,
        depth: 48,
        impactRating: 'not_rated',
        glazing: null,
        productApproval: null,
        roofSlope: null,
        curbHeight: null,
        uFactor: null,
        shgc: null,
        heightAboveFloor: null,
        designPressure: null,
      },
    },
  },
];

const AREA = { x: 1, y: 1, width: 20, height: 10 };

const lengthsOf = (markup: string) =>
  [...markup.matchAll(/<line ([^>]*)\/>/g)]
    .map((m) => m[1]!)
    .filter((a) => a.includes(`data-object-id="${SKY}"`))
    .map((a) => {
      const n = (k: string) => Number(new RegExp(`${k}="([^"]+)"`).exec(a)![1]);
      return { dashed: a.includes('stroke-dasharray'), len: Math.hypot(n('x2') - n('x1'), n('y2') - n('y1')) };
    });

function expectSkylight(markup: string) {
  const lines = lengthsOf(markup);
  expect(lines).toHaveLength(6);
  expect(lines.every((l) => l.dashed)).toBe(true);
  const sorted = lines.map((l) => Math.round(l.len * 1e4) / 1e4).sort();
  expect(sorted).toEqual([0.5, 0.5, 1, 1, 1.118, 1.118]);
}

describe('EZD-649 skylight on the printed sheets', () => {
  it('prints on the floor plan sheet as a dashed rectangle with both diagonals', () => {
    const { markup, shown } = sheetSvg(viewportDrawingList(stored, F1, 'proposed'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(shown).toContain(SKY);
    expectSkylight(markup);
  });

  it('prints the same on the RCP sheet (A6.0)', () => {
    const { markup, shown } = sheetSvg(rcpViewportDrawingList(stored, F1), { scale: QUARTER_INCH_SCALE, area: AREA });
    expect(shown).toContain(SKY);
    expectSkylight(markup);
  });
});
