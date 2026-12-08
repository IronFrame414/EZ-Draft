// EZD-666 (AC-EZD-666-3 "the floor's sheet SVG (EZD-702b) contains them"; phase-58 EZD-666 "In the drawing list
// (EZD-238) on its status layer, so the plan, sheets (EZD-702b) and PDF draw it"). The floor plan sheet is drawn by the
// sheet worker's viewport list (workers/sheet-job.ts viewportDrawingList, shared with the PDF export) and sheetSvg at
// quarter-inch scale (1/48 paper inch per model inch), as floor-sheet-stair.test.ts. Worked by hand: a New wall oven
// 30" x 24" draws four solid sides, the 30" ones 30/48 = 0.625" long on paper and the 24" ones 0.5"; a New Over the
// range microwave 30" x 16" draws 20 dashes (EZD-666 drawing test), 18 of 3/48 = 0.0625" and 2 of 1/48".
import {
  CURRENT_SCHEMA_VERSION,
  QUARTER_INCH_SCALE,
  sheetSvg,
  type StoredObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { viewportDrawingList } from '../../workers/sheet-job';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const MW = '00000000-0000-4000-8000-000000000666';
const WO = '00000000-0000-4000-8000-000000000667';

const fixture = (
  id: string,
  kind: string,
  width: number,
  depth: number,
  x: number,
  more: object,
): StoredObject => ({
  id,
  type: 'fixture',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x, y: 13 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: F1,
    attributes: { kind, width, depth, ...more },
  },
});

const stored: StoredObject[] = [
  {
    id: F1,
    type: 'floor',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { name: 'Floor 1', order: 1 },
  },
  fixture(MW, 'microwave', 30, 16, 60, { mount: 'over_range', connection: 'cord' }),
  fixture(WO, 'wall_oven', 30, 24, 200, { connection: 'hardwired' }),
];

const AREA = { x: 1, y: 1, width: 20, height: 10 };

function lineLengths(markup: string, id: string): number[] {
  const out: number[] = [];
  for (const m of markup.matchAll(/<line ([^>]*)\/>/g)) {
    const attrs = m[1]!;
    if (!attrs.includes(`data-object-id="${id}"`)) continue;
    const n = (k: string) => Number(new RegExp(`${k}="([^"]+)"`).exec(attrs)![1]);
    out.push(Math.round(Math.hypot(n('x2') - n('x1'), n('y2') - n('y1')) * 10000) / 10000);
  }
  return out.sort((a, b) => a - b);
}

describe('EZD-666 the microwave and wall oven on the floor plan sheet', () => {
  it('AC-3 the sheet SVG of their floor has the dashed microwave with MW and the solid wall oven with WO', () => {
    const { markup, shown } = sheetSvg(viewportDrawingList(stored, F1, 'proposed'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(shown).toContain(MW);
    expect(shown).toContain(WO);
    expect(lineLengths(markup, WO)).toEqual([0.5, 0.5, 0.625, 0.625]);
    const dashes = lineLengths(markup, MW);
    expect(dashes).toHaveLength(20);
    expect(dashes.filter((l) => Math.abs(l - 3 / 48) < 1e-3)).toHaveLength(18);
    expect(dashes.filter((l) => Math.abs(l - 1 / 48) < 1e-3)).toHaveLength(2);
    expect(markup).toMatch(new RegExp(`<text [^>]*data-object-id="${MW}"[^>]*>MW</text>`));
    expect(markup).toMatch(new RegExp(`<text [^>]*data-object-id="${WO}"[^>]*>WO</text>`));
    expect(markup).toContain(`data-object-id="${MW}" data-layer="new"`);
    expect(markup).toContain(`data-object-id="${WO}" data-layer="new"`);
  });
});
