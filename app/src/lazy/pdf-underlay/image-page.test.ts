// EZD-3073 (AC-EZD-3073-2 "On a 2000 px wide image, picking two points 1000 px apart and typing 10' sets the scale so
// the image draws 240" wide on the plan (120" / 1000 px = 0.12" per px)"): a plan image as a set-scale page and as
// the plan underlay. The image is stubbed (2000 x 1000 px) and the canvas is a stub that records its size, so no
// browser decoder is needed. Expected values are the AC's: 0.12 in per pixel, 240 in wide; 1000 px tall is 120 in.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calibrationOf, measureIn, parseCalibrationLength } from '../../lib/imports/scale-calibration';
import { imagePage } from './image-page';
import { drawUnderlay } from './pdf-page';

type StubCanvas = { width: number; height: number; getContext: () => unknown };
const drawn: unknown[][] = [];
const stubCanvas = (): StubCanvas => ({
  width: 0,
  height: 0,
  getContext: () => ({
    fillStyle: '',
    fillRect: () => {},
    drawImage: (...args: unknown[]) => drawn.push(args),
  }),
});

const prior = (globalThis as { document?: unknown }).document;
beforeEach(() => {
  drawn.length = 0;
  (globalThis as { document?: unknown }).document = { createElement: () => stubCanvas() };
});
afterEach(() => {
  (globalThis as { document?: unknown }).document = prior;
});

const bitmap = (width: number, height: number) =>
  ({ width, height }) as unknown as CanvasImageSource & { width: number; height: number };

describe('EZD-3073 plan image page', () => {
  it('one point is one image pixel; a click maps to the page and back', () => {
    const page = imagePage(bitmap(2000, 1000));
    expect([page.pageNumber, page.widthPt, page.heightPt]).toEqual([1, 2000, 1000]);
    // Drawn at half size in the set-scale step: image pixel (100, 50) of the drawing is pixel (200, 100) of the file,
    // 900 px up from its bottom edge.
    expect(page.toPdf(0.5, 100, 50)).toEqual([200, 900]);
    expect(page.toImage(0.5, [200, 900])).toEqual({ x: 100, y: 50 });
  });

  it('AC-EZD-3073-2 two points 1000 px apart and 10\' typed: 0.12 in per px, the image 240 in wide', async () => {
    const page = imagePage(bitmap(2000, 1000));
    const typed = parseCalibrationLength(`10'`);
    expect(typed).toMatchObject({ ok: true, inches: 120 });
    if (!typed.ok) return;
    // Two clicks on the set-scale drawing at scale 0.36 (720 / 2000), 360 drawn pixels = 1000 image pixels apart.
    const s = 0.36;
    const a = page.toPdf(s, 90, 180);
    const b = page.toPdf(s, 450, 180);
    const cal = calibrationOf(page.pageNumber, a, b, typed.inches);
    expect(cal).not.toBeNull();
    if (cal === null) return;
    expect(cal.lengthIn / Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(0.12, 10);
    expect(measureIn(cal, [0, 0], [2000, 0])).toBeCloseTo(240, 9);

    const { image, corners } = await drawUnderlay(page, cal);
    // Drawn at its own size (never enlarged): 2000 x 1000 px.
    expect([image.width, image.height]).toEqual([2000, 1000]);
    const [tl, tr, br, bl] = corners;
    expect(tr.x - tl.x).toBeCloseTo(240, 9);
    expect(br.x - bl.x).toBeCloseTo(240, 9);
    expect(tl.y - bl.y).toBeCloseTo(120, 9);
    expect(tr.y - tl.y).toBeCloseTo(0, 9);
    // The first point sits at the plan origin (EZD-304 placement): 250 px from the left = 30 in, 500 px from the top.
    expect(tl.x).toBeCloseTo(-30, 9);
    expect(tl.y).toBeCloseTo(60, 9);
    expect(drawn).toHaveLength(1);
  });

  it('a large image is drawn at 4096 px but still lies at its real size', async () => {
    const page = imagePage(bitmap(8192, 4096));
    const cal = calibrationOf(1, [0, 0], [1000, 0], 120);
    expect(cal).not.toBeNull();
    if (cal === null) return;
    const { image, corners } = await drawUnderlay(page, cal);
    expect([image.width, image.height]).toEqual([4096, 2048]);
    // 8192 px x 0.12 in per px.
    expect(corners[1].x - corners[0].x).toBeCloseTo(983.04, 9);
  });
});
