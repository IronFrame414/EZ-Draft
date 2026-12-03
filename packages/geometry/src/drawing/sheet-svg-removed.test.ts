// EZD-718 (vault/build/assumptions/EZD-718.md Settled "Which objects count as changed": "A removed object is clouded
// at its outline in the last sent version"): sheetSvg marks where each removed object was, placed as the drawing
// places its own items, without drawing it. Expected places worked by hand from the placement rule (the drawing's
// centre at the area's centre, model y up to paper y down, `scale` paper inches per model inch).
import { describe, expect, it } from 'vitest';
import { sheetSvg, type DrawingList } from '../index';

const list = (items: DrawingList['items']): DrawingList => ({ level: 'L', items, omitted: [] });
const today = list([
  { kind: 'line', layer: 'new', objectId: 'A', role: 'cut', from: { x: 0, y: 0 }, to: { x: 120, y: 0 } },
]);
const gone = list([
  { kind: 'line', layer: 'existing', objectId: 'R', role: 'cut', from: { x: 0, y: 60 }, to: { x: 120, y: 60 } },
  { kind: 'line', layer: 'existing', objectId: 'R', role: 'cut', from: { x: 0, y: 66 }, to: { x: 120, y: 66 } },
]);
const AREA = { x: 1, y: 1, width: 20, height: 10 };

describe('EZD-718 sheetSvg removed objects', () => {
  it('gives one invisible box over each removed object, placed by the drawing that is left', () => {
    const { markup, shown } = sheetSvg(today, { scale: 1 / 48, area: AREA, removed: gone });
    // The drawing left is A alone: centre (60, 0) at the area centre (11, 6). R spans x 0..120 (paper 9.75..12.25)
    // and y 60..66 (paper 6 - 60/48 = 4.75 up to 6 - 66/48 = 4.625).
    const boxes = [...markup.matchAll(/<polygon points="([^"]*)" fill="none" stroke="none" data-removed="" data-object-id="R"\/>/g)];
    expect(boxes).toHaveLength(1);
    const v = boxes[0]![1]!.split(/[ ,]/).map(Number);
    expect(v).toEqual([9.75, 4.75, 12.25, 4.75, 12.25, 4.625, 9.75, 4.625]);
    // Nothing removed is drawn, and the removed object is not listed as shown.
    expect(markup).not.toMatch(/<line[^>]*data-object-id="R"/);
    expect(shown).toEqual(['A']);
  });

  it('draws exactly as before when nothing was removed', () => {
    expect(sheetSvg(today, { scale: 1 / 48, area: AREA, removed: list([]) }).markup).toBe(
      sheetSvg(today, { scale: 1 / 48, area: AREA }).markup,
    );
  });
});
