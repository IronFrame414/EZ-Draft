// EZD-3089 (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper": "Plans use a standard architectural
// scale (1/4" = 1'-0", 3/8", 1/2") chosen as the largest that fits the drawing area. The user can override it"; audit
// spec Q1 "Plan scale must drop below 1/4" = 1'-0" where a plan does not fit on letter"): a default plan viewport takes
// the largest of 1/2", 3/8", 1/4", 3/16" and 1/8" = 1'-0" at which the plan fits, else NTS; a stored viewport keeps its
// scale. Expected values are the acceptance criteria's worked examples (AC-EZD-3089-1 to -4): a drawing area 10" x 7.5".
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, splitPrintMarkBand, type DrawingList, type SheetArea } from '@ezdraft/geometry';
import {
  PLAN_FIT_SCALES,
  changeViewports,
  fitPlanScale,
  fitsPlanScale,
  sheetScaleLabel,
  sheetViewports,
  viewportScaleLabel,
} from './viewport';
import { FLOOR_PLAN_SHEET } from './sheet-set';
import { drawInArea, fittedPlanScale, runSheetJob } from '../../workers/sheet-job';
import { createSheetRenderer, sheetJobInputs, type SheetRenderRequest } from '../../lazy/sheets/renderer';

const AREA = { width: 10, height: 7.5 };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// A plan `w` x `h` model inches: its outline as four lines.
function plan(w: number, h: number): DrawingList {
  const p = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  return {
    level: id(1),
    omitted: [],
    items: p.map((from, i) => ({
      layer: 'existing' as const,
      objectId: id(2),
      kind: 'line' as const,
      role: 'cut' as const,
      from,
      to: p[(i + 1) % 4]!,
    })),
  };
}

// A viewport column whose part above the print marks is the 10" x 7.5" drawing area.
function column(): SheetArea {
  const band = splitPrintMarkBand({ x: 1, y: 1, width: 10, height: 20 }).band.height;
  return { x: 1, y: 1, width: AREA.width, height: AREA.height + band };
}

describe('EZD-3089 the largest standard plan scale that fits', () => {
  it('tries 1/2", 3/8", 1/4", 3/16" and 1/8" = 1\'-0", largest first', () => {
    expect(PLAN_FIT_SCALES).toEqual(['1/2', '3/8', '1/4', '3/16', '1/8']);
  });

  it('AC-EZD-3089-1: a 20\' x 30\' plan does not fit at 1/2" or 3/8" and gets 1/4" = 1\'-0"', () => {
    // 1/2": 10" x 15"; 3/8": 7.5" x 11.25" (too tall for 7.5"); 1/4": 5" x 7.5", an exact fit.
    expect(fitPlanScale({ width: 240, height: 360 }, AREA)).toBe('1/4');
    // Laid the other way (30' across) it is 7.5" x 5" at 1/4", and 11.25" x 7.5" at 3/8" is too wide.
    expect(fitPlanScale({ width: 360, height: 240 }, AREA)).toBe('1/4');
    expect(fittedPlanScale(plan(240, 360), column())).toBe('1/4');
  });

  it('AC-EZD-3089-2: a 40\' x 50\' plan gets 1/8" = 1\'-0"; a 100\' x 100\' plan fits none and is NTS', () => {
    // 1/4": 10" x 12.5"; 3/16": 7.5" x 9.375"; 1/8": 5" x 6.25".
    expect(fitPlanScale({ width: 480, height: 600 }, AREA)).toBe('1/8');
    expect(fittedPlanScale(plan(480, 600), column())).toBe('1/8');
    // 1/8": 12.5" x 12.5".
    expect(fitPlanScale({ width: 1200, height: 1200 }, AREA)).toBe('nts');
    expect(viewportScaleLabel(fitPlanScale({ width: 1200, height: 1200 }, AREA))).toBe('NTS');
  });

  it('AC-EZD-3089-2: the NTS plan is shrunk to fit its area', () => {
    const area = column();
    const svg = drawInArea(plan(1200, 1200), 0.25 / 12, area, undefined, true);
    expect(svg.scale).toBe('nts');
    // Every coordinate of the drawing lies inside the area.
    const numbers = [...svg.markup.matchAll(/(?:x1|x2|y1|y2)="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    expect(numbers.length).toBeGreaterThan(0);
    const xs = [...svg.markup.matchAll(/x[12]="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    const ys = [...svg.markup.matchAll(/y[12]="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    for (const x of xs) expect(x >= area.x - 1e-6 && x <= area.x + area.width + 1e-6).toBe(true);
    for (const y of ys) expect(y >= area.y - 1e-6 && y <= area.y + area.height + 1e-6).toBe(true);
  });

  it('AC-EZD-3089-3: an 8\' x 10\' plan gets 1/2" = 1\'-0" (4" x 5"), never a larger scale', () => {
    expect(fitPlanScale({ width: 96, height: 120 }, AREA)).toBe('1/2');
    // Even a very small plan stops at 1/2".
    expect(fitPlanScale({ width: 12, height: 12 }, AREA)).toBe('1/2');
  });

  it('a fitted plan is drawn at the scale it took, and a plan at a given scale answers none', () => {
    const fitted = drawInArea(plan(480, 600), 0.25 / 12, column(), undefined, true);
    expect(fitted.scale).toBe('1/8');
    // The outline prints 5" x 6.25" (AC-EZD-3089-2).
    const outline = [...fitted.markup.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*data-role="cut"/g)];
    const xs = outline.flatMap((m) => [Number(m[1]), Number(m[3])]);
    const ys = outline.flatMap((m) => [Number(m[2]), Number(m[4])]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(5, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(6.25, 6);
    expect(drawInArea(plan(480, 600), 0.375 / 12, column()).scale).toBeUndefined();
  });
});

describe('EZD-3089 a stored viewport is the override', () => {
  it('only a default plan viewport (not stored) takes the fitted scale; elevations keep 1/2"', () => {
    const defaults = sheetViewports(null, FLOOR_PLAN_SHEET);
    expect(defaults.map((v) => fitsPlanScale(v))).toEqual([true]);
    expect(fitsPlanScale({ kind: 'plan', id: id(9) })).toBe(false);
    expect(fitsPlanScale({ kind: 'elevation', id: null })).toBe(false);
  });

  it('AC-EZD-3089-4: a viewport set to 3/8" stays 3/8" when the plan or the paper changes; the title block prints it', () => {
    const changed = changeViewports(null, FLOOR_PLAN_SHEET, { kind: 'update', index: 0, patch: { scale: '3/8' } }, () =>
      id(9),
    )!;
    const data = { viewports: changed.viewports, viewportSheets: changed.viewportSheets };
    const [vp] = sheetViewports(data, FLOOR_PLAN_SHEET);
    expect(vp!.scale).toBe('3/8');
    expect(fitsPlanScale(vp!)).toBe(false);
    // The sheet's title block scale.
    expect(sheetScaleLabel([vp!])).toBe('3/8" = 1\'-0"');
    // Drawn without fitting, whatever the plan's size: no fitted scale comes back.
    expect(drawInArea(plan(1200, 1200), 0.375 / 12, column()).scale).toBeUndefined();
  });

  it('a change to a sheet writes its default plan out at the scale it was shown at', () => {
    const shown = [{ ...sheetViewports(null, FLOOR_PLAN_SHEET)[0]!, scale: '1/8' as const }];
    const changed = changeViewports(
      null,
      FLOOR_PLAN_SHEET,
      { kind: 'update', index: 0, patch: { view: 'existing' } },
      () => id(9),
      [],
      shown,
    )!;
    expect(changed.viewports[0]!.scale).toBe('1/8');
    expect(changed.viewports[0]!.view).toBe('existing');
  });
});

describe('EZD-3089 the preview fits a default plan and reports the scale it took', () => {
  // A 40' x 50' house: four walls on one floor (Objects, as the editor holds the model).
  const F1 = id(1);
  const wall = (start: { x: number; y: number }, end: { x: number; y: number }) => ({
    type: 'wall',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { start, end },
      status: 'new',
      level: F1,
      attributes: {
        thickness: 4.5,
        thicknessSide: 'right',
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: [{ material: 'stud', thickness: 4.5 }],
      },
    },
  });
  const objects = new Map<string, { type: string; schemaVersion: number; data: unknown }>([
    [F1, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }],
    [id(2), wall({ x: 0, y: 0 }, { x: 480, y: 0 })],
    [id(3), wall({ x: 480, y: 0 }, { x: 480, y: 600 })],
    [id(4), wall({ x: 480, y: 600 }, { x: 0, y: 600 })],
    [id(5), wall({ x: 0, y: 600 }, { x: 0, y: 0 })],
  ]) as never;
  const request = (viewports: SheetRenderRequest['viewports']): SheetRenderRequest => ({
    objects,
    size: '8.5x11',
    sheet: FLOOR_PLAN_SHEET,
    viewports,
  });

  it('a default (unstored) plan viewport is sent to be fitted; a stored one and an elevation are not', () => {
    const inputs = sheetJobInputs(
      request([
        { ...sheetViewports(null, FLOOR_PLAN_SHEET)[0]! },
        { id: id(9), kind: 'plan', level: null, view: 'proposed', scale: '3/8' },
        { id: null, kind: 'elevation', level: null, view: 'proposed', scale: '1/2' },
      ]),
    );
    expect(inputs.map((i) => i.fit === true)).toEqual([true, false, false]);
    expect(inputs[1]!.scale).toBe(0.375 / 12);
  });

  it('on letter the default plan is drawn below 1/4" and the renderer answers that scale; 3/8" stays 3/8"', async () => {
    const renderer = createSheetRenderer(async (input) => runSheetJob(input));
    const fitted = await renderer.render(request([{ ...sheetViewports(null, FLOOR_PLAN_SHEET)[0]! }]));
    expect(['3/16', '1/8', 'nts']).toContain(fitted!.viewportScales![0]);
    const kept = await renderer.render(
      request([{ id: id(9), kind: 'plan', level: null, view: 'proposed', scale: '3/8' }]),
    );
    expect(kept!.viewportScales).toBeUndefined();
    renderer.dispose();
  });
});
