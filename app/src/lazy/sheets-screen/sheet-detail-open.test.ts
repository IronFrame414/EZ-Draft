// EZD-811 (vault/build/assumptions/EZD-811.md Settled "Sheet callouts": "A click on a detail's title bubble or an
// EZD-704 callout naming it opens the detail").
import { describe, expect, it } from 'vitest';
import type { Objects } from '../../editor/model/patches';
import { detailAt, detailNamedBy } from './sheet-detail-open';

const D = '00000000-0000-4000-8000-0000000000d1';
const E = '00000000-0000-4000-8000-0000000000d2';

const objects: Objects = new Map([
  [D, { type: 'detail', schemaVersion: 7, data: { number: 3, placement: { sheet: 'A5.0', position: { x: 1, y: 1 } } } }],
  [E, { type: 'detail', schemaVersion: 7, data: { number: 4, placement: null } }],
]);

describe('EZD-811 sheet detail open', () => {
  it('a callout names the placed detail whose number is its label, on its target sheet', () => {
    expect(detailNamedBy(objects, { label: '3', target: 'A5.0' })).toBe(D);
    expect(detailNamedBy(objects, { label: '3', target: 'A4.0' })).toBeNull();
    // Detail 4 is not placed on a sheet, so no callout names it.
    expect(detailNamedBy(objects, { label: '4', target: 'A5.0' })).toBeNull();
    expect(detailNamedBy(objects, { label: 'A', target: 'A5.0' })).toBeNull();
  });

  it('a click on a placed detail, or inside its box on screen, names that detail', () => {
    // Stand-ins for the sheet's SVG elements (the app tests run without a DOM).
    const group = {
      getAttribute: (n: string) => (n === 'data-detail-id' ? D : null),
      getBoundingClientRect: () => ({ left: 100, top: 100, right: 200, bottom: 160, width: 100, height: 60 }),
    };
    const bubble = { closest: (sel: string) => (sel === '[data-detail-id]' ? group : null) };
    const other = { closest: () => null };
    const root = { querySelectorAll: () => [group] } as unknown as ParentNode;
    expect(detailAt(root, bubble as unknown as EventTarget, 0, 0)).toBe(D);
    // Between strokes: the press lands on the sheet, inside the detail's box.
    expect(detailAt(root, other as unknown as EventTarget, 150, 130)).toBe(D);
    expect(detailAt(root, other as unknown as EventTarget, 250, 130)).toBeNull();
    expect(detailAt(null, null, 150, 130)).toBeNull();
  });
});
