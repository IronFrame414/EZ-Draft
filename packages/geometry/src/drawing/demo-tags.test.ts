// EZD-3077 (spec row D1 "demo items, dashed and tagged"; AC-EZD-3077-1, -2): one DEMO tag per demo object, in the
// note size, 3/32" on paper (6.75 pt), centred on the object's demo linework.
import { describe, expect, it } from 'vitest';
import { SHEET_ANNOTATION_SCALE } from '../dimensions/items';
import { DEMO_TAG_TEXT, demoTags } from './demo-tags';
import type { DrawingList } from './types';

const list: DrawingList = {
  level: 'l',
  items: [
    { kind: 'line', role: 'cut', layer: 'demo', objectId: 'W1', from: { x: 0, y: 0 }, to: { x: 90, y: 0 } },
    { kind: 'line', role: 'cut', layer: 'existing', objectId: 'W2', pen: 'gray', from: { x: 90, y: 0 }, to: { x: 150, y: 0 } },
    { kind: 'line', role: 'cut', layer: 'demo', objectId: 'w1', from: { x: 0, y: 4.5 }, to: { x: 90, y: 4.5 } },
    { kind: 'arc', role: 'beyond', layer: 'demo', objectId: 'D1', center: { x: 20, y: 30 }, radius: 10, startAngle: 0, endAngle: 90 },
  ],
  omitted: [],
};

describe('EZD-3077 demoTags', () => {
  const out = demoTags(list, SHEET_ANNOTATION_SCALE);
  const tags = out.items.filter((i) => i.kind === 'text');

  it('adds one DEMO tag per demo object and none for existing items', () => {
    expect(DEMO_TAG_TEXT).toBe('DEMO');
    expect(tags.map((t) => t.objectId.toLowerCase())).toEqual(['w1', 'd1']);
    for (const t of tags) {
      expect(t.layer).toBe('demo');
      expect(t.pen).toBeUndefined();
      if (t.kind === 'text') {
        expect(t.text).toBe('DEMO');
        expect(t.sizePt).toBeCloseTo((3 / 32) * 72, 9);
        expect(t.widthPt).toBeGreaterThan(0);
      }
    }
  });

  it('centres each tag on the box of its object demo linework, placed after its last item', () => {
    const [w, d] = tags;
    expect(w!.kind === 'text' && w!.at).toEqual({ x: 45, y: 2.25 });
    expect(d!.kind === 'text' && d!.at).toEqual({ x: 20, y: 30 });
    expect(out.items.indexOf(w!)).toBe(3);
    expect(out.items).toHaveLength(list.items.length + 2);
  });

  it('does not change the input list', () => {
    expect(list.items).toHaveLength(4);
  });
});
