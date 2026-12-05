// EZD-645 (AC-EZD-645-3 "the floor's sheet SVG (EZD-702b) contains its tread lines"; phase-57 EZD-645 "in the drawing
// list (EZD-238) on its status layer, so the plan, sheets (EZD-702b) and PDF draw it"). The floor plan sheet is drawn
// by the sheet worker's viewport list (workers/sheet-job.ts viewportDrawingList, shared with the PDF export) and
// sheetSvg at quarter-inch scale (1/48 paper inch per model inch). Worked by hand: a New stair going up +y from (0, 0),
// 36" wide, 14 risers with 10" treads, draws 13 nosing lines 10" apart plus the top riser 130" up, each straight across
// the 36" width; on paper each is 36/48 = 0.75" long and they sit 10/48 = 0.2083" apart, paper y down so the bottom
// nosing is lowest on the sheet.
import { CURRENT_SCHEMA_VERSION, QUARTER_INCH_SCALE, sheetSvg, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { viewportDrawingList } from '../../workers/sheet-job';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const STAIR = '00000000-0000-4000-8000-000000000645';

const stored = (status: 'new' | 'existing'): StoredObject[] => [
  { id: F1, type: 'floor', schema_version: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } },
  {
    id: STAIR,
    type: 'stair',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { point: { x: 0, y: 0 }, axis: { x: 0, y: 1 } },
      status,
      level: F1,
      attributes: {
        shape: 'straight',
        width: 36,
        riserCount: 14,
        riserHeight: 7.75,
        treadDepth: 10,
        solidRisers: true,
        handrails: 'one_side',
        headroom: 80,
        topLanding: 36,
        bottomLanding: 36,
        location: 'interior',
        nosingProjection: null,
        handrailHeight: null,
        handrailProfile: null,
        underStairEnclosed: null,
        existingHandrailSound: null,
      },
    },
  },
];

const AREA = { x: 1, y: 1, width: 20, height: 10 };

function stairLines(markup: string): { x1: number; y1: number; x2: number; y2: number }[] {
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const m of markup.matchAll(/<line ([^>]*)\/>/g)) {
    const attrs = m[1]!;
    if (!attrs.includes(`data-object-id="${STAIR}"`)) continue;
    const n = (k: string) => Number(new RegExp(`${k}="([^"]+)"`).exec(attrs)![1]);
    out.push({ x1: n('x1'), y1: n('y1'), x2: n('x2'), y2: n('y2') });
  }
  return out;
}

describe('EZD-645 the stair on the floor plan sheet', () => {
  it('AC-3 the sheet SVG of its floor has its 13 tread lines and the top riser, 10/48 in. apart, and UP', () => {
    const list = viewportDrawingList(stored('new'), F1, 'proposed');
    const { markup, shown } = sheetSvg(list, { scale: QUARTER_INCH_SCALE, area: AREA });
    expect(shown).toContain(STAIR);
    const across = stairLines(markup).filter(
      (l) => Math.abs(l.y1 - l.y2) < 1e-6 && Math.abs(Math.abs(l.x2 - l.x1) - 0.75) < 1e-3,
    );
    expect(across).toHaveLength(14);
    // Paper y down: the bottom nosing is the largest y; each next line is 10/48" higher on the sheet.
    const ys = across.map((l) => l.y1).sort((a, b) => b - a);
    for (let k = 1; k < ys.length; k++) expect(ys[k - 1]! - ys[k]!).toBeCloseTo(10 / 48, 3);
    expect(markup).toMatch(new RegExp(`<text [^>]*data-object-id="${STAIR}"[^>]*>UP</text>`));
    expect(markup).toContain(`data-object-id="${STAIR}" data-layer="new"`);
  });

  it('a New stair is not on the Existing plan; an Existing one is, on the existing layer', () => {
    const existingView = sheetSvg(viewportDrawingList(stored('new'), F1, 'existing'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(existingView.markup).not.toContain(STAIR);
    const kept = sheetSvg(viewportDrawingList(stored('existing'), F1, 'existing'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(kept.markup).toContain(`data-object-id="${STAIR}" data-layer="existing"`);
  });
});
