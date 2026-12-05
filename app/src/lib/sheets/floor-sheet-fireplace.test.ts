// EZD-653 (AC-EZD-653-3 "the floor's sheet SVG contains it"; phase-57 EZD-653 "in the drawing list"). The floor plan
// sheet is drawn by the sheet worker's viewport list (workers/sheet-job.ts viewportDrawingList, shared with the PDF
// export) and sheetSvg at quarter-inch scale (1/48 paper inch per model inch). Worked by hand: a New masonry fireplace
// whose opening middle is (0, 28), axis (-1, 0) (front +y), 36" opening, firebox drawn 20" deep: its hearth extension
// runs 20" in front and 12" each side, so its front line is 60" long (x -30 to 30) at y 48; on paper 60/48 = 1.25" long.
// Its masonry hatch draws as the hatch group of the same object.
import { CURRENT_SCHEMA_VERSION, QUARTER_INCH_SCALE, sheetSvg, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { viewportDrawingList } from '../../workers/sheet-job';

const F1 = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const FP = '00000000-0000-4000-8000-000000000653';

const stored = (status: 'new' | 'existing'): StoredObject[] => [
  { id: F1, type: 'floor', schema_version: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } },
  {
    id: FP,
    type: 'fireplace',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 0, y: 28 }, axis: { x: -1, y: 0 } },
      status,
      level: F1,
      attributes: {
        construction: 'masonry',
        fuel: 'wood',
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 20,
        hearthSides: 12,
        chimney: 'masonry',
        surround: 'masonry_veneer',
        glassDoors: false,
        exteriorAir: true,
        fireboxDepth: null,
        rumford: null,
        hearthThickness: null,
        extensionThickness: null,
        fireboxFloorAbove: null,
        mantelHeight: null,
        mantelProjection: null,
        nearestTrim: null,
        manufacturerModel: null,
      },
    },
  },
];

const AREA = { x: 1, y: 1, width: 20, height: 10 };

describe('EZD-653 the fireplace on the floor plan sheet', () => {
  it('AC-3 the sheet SVG of its floor has its lines, its hearth front 1.25 in. long, and its hatch, on the new layer', () => {
    const list = viewportDrawingList(stored('new'), F1, 'proposed');
    const { markup, shown } = sheetSvg(list, { scale: QUARTER_INCH_SCALE, area: AREA });
    expect(shown).toContain(FP);
    expect(markup).toContain(`data-object-id="${FP}" data-layer="new"`);
    const lines = [...markup.matchAll(/<line ([^>]*)\/>/g)]
      .map((m) => m[1]!)
      .filter((a) => a.includes(`data-object-id="${FP}"`))
      .map((a) => {
        const n = (k: string) => Number(new RegExp(`${k}="([^"]+)"`).exec(a)![1]);
        return { x1: n('x1'), y1: n('y1'), x2: n('x2'), y2: n('y2') };
      });
    expect(lines.length).toBeGreaterThan(10);
    const front = lines.filter(
      (l) => Math.abs(l.y1 - l.y2) < 1e-6 && Math.abs(Math.abs(l.x2 - l.x1) - 1.25) < 1e-3,
    );
    expect(front.length).toBeGreaterThanOrEqual(1);
    // The masonry hatch prints as one path of the fireplace's.
    expect(markup).toMatch(new RegExp(`<path d="M [^"]+"[^>]*data-object-id="${FP}"`));
  });

  it('a New fireplace is not on the Existing plan; an Existing one is, on the existing layer', () => {
    const existingView = sheetSvg(viewportDrawingList(stored('new'), F1, 'existing'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(existingView.markup).not.toContain(FP);
    const kept = sheetSvg(viewportDrawingList(stored('existing'), F1, 'existing'), {
      scale: QUARTER_INCH_SCALE,
      area: AREA,
    });
    expect(kept.markup).toContain(`data-object-id="${FP}" data-layer="existing"`);
  });
});
