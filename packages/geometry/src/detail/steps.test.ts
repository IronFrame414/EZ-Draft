// EZD-808 (AC-EZD-808-1 "Steps print with the detail in preview."; vault/build/assumptions/EZD-808.md Settled "Layers"
// (hidden layers do not print) and "AC-EZD-808-1" (a numbered STEPS block beside the detail in its drawing list)).
// Expected values worked by hand: 1 1/2" = 1'-0" prints 0.125 paper inch per model inch; Q-0664 notes 3/32" = 6.75 pt,
// the heading one size up 1/8" = 9 pt; DM Mono advances are 600/1000 em, so a character is 0.6 × size pt wide.
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData, type DetailShape } from '../schema';
import { detailPrintItems, detailStepItems, stepLines } from './steps';

const A = '00000000-0000-4000-8000-0000000000aa';
const B = '00000000-0000-4000-8000-0000000000bb';
const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SCALE = 0.125;

const rect = (
  id: string,
  layer: string,
  a: [number, number],
  b: [number, number],
): DetailShape => ({
  id,
  role: 'cut',
  layer,
  kind: 'rectangle',
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
});

function detail(steps: string[], over: Partial<DetailData> = {}): DetailData {
  const d = newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: A,
    layerName: 'Layer 1',
  });
  return {
    ...d,
    layers: [
      { id: A, name: 'Layer 1', visible: true, locked: false },
      { id: B, name: 'Layer 2', visible: true, locked: false },
    ],
    shapes: [rect(sid(1), A, [0, 0], [10, 4])],
    steps: steps.map((text, i) => ({ id: sid(100 + i), text, layer: null })),
    ...over,
  };
}

const texts = (d: DetailData) =>
  detailPrintItems(d, SCALE).flatMap((i) => (i.kind === 'text' ? [i] : []));

describe('EZD-808 AC-EZD-808-1 steps print with the detail', () => {
  it('a STEPS heading and numbered step lines print beside the detail, in order', () => {
    const t = texts(detail(['Cut blocking', 'Fasten shelf']));
    expect(t.map((i) => i.text)).toEqual(['STEPS', '1. Cut blocking', '2. Fasten shelf']);
  });

  it('the heading prints 1/8" (9 pt) and step lines 3/32" (6.75 pt), at any scale', () => {
    for (const scale of [0.125, 0.25, 1]) {
      const t = detailStepItems(detail(['Cut blocking']), scale).flatMap((i) =>
        i.kind === 'text' ? [i] : [],
      );
      expect(t.map((i) => i.sizePt)).toEqual([9, 6.75]);
    }
  });

  it('the block starts 1/2" of paper right of the detail, level with its top, lines one pitch apart', () => {
    // Detail box 0..10 × 0..4. Gap 0.5 / 0.125 = 4 → left edge x = 14.
    // "STEPS": 5 × 0.6 × 9 = 27 pt = 0.375 paper in = 3 model in → centre x = 14 + 1.5 = 15.5, y = 4.
    // Heading pitch 9 × 1.5 = 13.5 pt = 1.5 model in → step 1 at y = 2.5.
    // "1. Cut blocking" (15 chars): 15 × 0.6 × 6.75 = 60.75 pt = 6.75 model in → centre x = 14 + 3.375 = 17.375.
    // Step pitch 6.75 × 1.5 = 10.125 pt = 1.125 model in → step 2 at y = 1.375.
    // "2. Fasten shelf" (15 chars) → centre x = 17.375.
    const t = texts(detail(['Cut blocking', 'Fasten shelf']));
    expect(t.map((i) => i.at)).toEqual([
      { x: 15.5, y: 4 },
      { x: 17.375, y: 2.5 },
      { x: 17.375, y: 1.375 },
    ]);
    expect(t.map((i) => i.widthPt)).toEqual([27, 60.75, 60.75]);
    for (const i of t) {
      expect(i.font).toBe('dm-mono-400');
      expect(i.align).toBe('center');
      expect(i.rotationDeg).toBe(0);
    }
  });

  it('the detail drawing itself is in the list too, ahead of the block', () => {
    const items = detailPrintItems(detail(['Cut blocking']), SCALE);
    // A rectangle draws as its 4 sides.
    expect(items.slice(0, 4).every((i) => i.kind === 'line')).toBe(true);
    expect(items.slice(4).every((i) => i.kind === 'text')).toBe(true);
  });

  it('a long step wraps at 3" of paper; the wrapped part starts under the text, past the number', () => {
    // 3" = 216 pt; a 6.75 pt character is 4.05 pt, so 53 characters fit (53 × 4.05 = 214.65).
    // "1. " + five 9-letter words = 3 + 45 + 4 spaces = 52 characters: fits. The sixth word wraps.
    const w = 'abcdefghi';
    const t = texts(detail([Array(6).fill(w).join(' ')]));
    expect(t.map((i) => i.text)).toEqual(['STEPS', `1. ${Array(5).fill(w).join(' ')}`, w]);
    // The wrapped word: indent "1. " = 3 × 4.05 = 12.15 pt; width 9 × 4.05 = 36.45 pt; centre at
    // 12.15 + 18.225 = 30.375 pt = 30.375 / 72 / 0.125 = 3.375 model in → x = 14 + 3.375 = 17.375; y = 2.5 − 1.125.
    expect(t[2]!.at.x).toBeCloseTo(17.375, 9);
    expect(t[2]!.at.y).toBeCloseTo(1.375, 9);
  });

  it('blank steps do not print, and the rest number on from 1', () => {
    expect(stepLines(detail(['Cut blocking', '  ', 'Fasten shelf']))).toEqual([
      '1. Cut blocking',
      '2. Fasten shelf',
    ]);
  });

  it('no steps with text: no block', () => {
    expect(texts(detail([]))).toEqual([]);
    expect(texts(detail(['', ' ']))).toEqual([]);
  });
});

describe('EZD-808 hidden layers do not print', () => {
  it('a shape on a hidden layer is not in the list, and the block sits beside the shown shapes only', () => {
    const d = detail(['Cut blocking'], {
      layers: [
        { id: A, name: 'Layer 1', visible: true, locked: false },
        { id: B, name: 'Layer 2', visible: false, locked: false },
      ],
      shapes: [rect(sid(1), A, [0, 0], [10, 4]), rect(sid(2), B, [0, 0], [40, 20])],
    });
    const items = detailPrintItems(d, SCALE);
    expect(items.filter((i) => i.objectId === sid(2))).toEqual([]);
    expect(items.filter((i) => i.objectId === sid(1))).toHaveLength(4);
    // Beside the 10 × 4 box (left edge 14), not the hidden 40 × 20 one.
    const heading = items.find((i) => i.kind === 'text');
    expect(heading?.kind === 'text' && heading.at).toEqual({ x: 15.5, y: 4 });
  });

  it('showing the layer again prints its shapes', () => {
    const d = detail([], { shapes: [rect(sid(2), B, [0, 0], [40, 20])] });
    expect(detailPrintItems(d, SCALE).filter((i) => i.objectId === sid(2))).toHaveLength(4);
  });
});
