// EZD-811 (vault/build/assumptions/EZD-811.md Settled "Plan bubble data": "'{n}' before placement and '{n} / {sheet}'
// after", same marker as EZD-704's sheet callout: a 1/4" paper bubble with a line across, number above, sheet below).
import { describe, expect, it } from 'vitest';
import { SHEET_ANNOTATION_SCALE } from '../dimensions/items';
import { newDetailData, type ModelDocument, type ModelObject } from '../schema';
import { buildDrawingList } from '../drawing/build';
import type { DrawingView } from '../drawing/types';
import {
  detailCalloutItems,
  detailCalloutPlanItems,
  detailCalloutText,
  type DetailCalloutObject,
} from './callout-drawing';

const LEVEL = '00000000-0000-4000-8000-000000000001';
const DETAIL = '00000000-0000-4000-8000-000000000002';

const bubble: DetailCalloutObject = {
  id: '00000000-0000-4000-8000-000000000003',
  type: 'detail_callout',
  data: {
    geometry: { points: [{ x: 10, y: 20 }] },
    level: LEVEL,
    attributes: { kind: 'bubble', detailId: DETAIL },
  },
};

const texts = (items: ReturnType<typeof detailCalloutItems>) =>
  items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));

describe('EZD-811 detail callout drawing', () => {
  it('reads "{n}" before placement and "{n} / {sheet}" after', () => {
    expect(detailCalloutText({ number: 3, sheet: null })).toBe('3');
    expect(detailCalloutText({ number: 3, sheet: 'A5.0' })).toBe('3 / A5.0');
  });

  it('draws the bubble on the annotation layer with the number, and the sheet once placed', () => {
    const before = detailCalloutItems(bubble, { number: 3, sheet: null }, SHEET_ANNOTATION_SCALE);
    expect(before.every((i) => i.layer === 'dimensions')).toBe(true);
    expect(texts(before)).toEqual(['3']);
    const after = detailCalloutItems(bubble, { number: 3, sheet: 'A5.0' }, SHEET_ANNOTATION_SCALE);
    expect(texts(after)).toEqual(['3', 'A5.0']);
    // 1/4" paper at 1/4" = 1'-0" is 12" of model.
    const circle = after.find((i) => i.kind === 'arc');
    expect(circle).toMatchObject({ center: { x: 10, y: 20 }, radius: 12, startAngle: 0, endAngle: 360 });
  });

  it('a section draws its cut line to the second point', () => {
    const section: DetailCalloutObject = {
      ...bubble,
      data: {
        ...bubble.data,
        geometry: { points: [{ x: 0, y: 0 }, { x: 0, y: 100 }] },
        attributes: { kind: 'section', detailId: DETAIL },
      },
    };
    const items = detailCalloutItems(section, { number: 1, sheet: null }, SHEET_ANNOTATION_SCALE);
    const lines = items.filter((i) => i.kind === 'line');
    expect(lines.some((l) => l.kind === 'line' && l.to.y === 100 && l.from.y === 12)).toBe(true);
  });

  it('the plan drawing list reads the linked detail: its number, and its sheet once placed', () => {
    const V = { level: LEVEL, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 10 } as DrawingView;
    const detail = (placed: boolean): ModelObject =>
      ({
        id: DETAIL,
        type: 'detail',
        data: {
          ...newDetailData({
            number: 1,
            title: 'Section',
            scale: '1-1/2',
            start: 'cut',
            layerId: '00000000-0000-4000-8000-000000000004',
            layerName: 'Layer 1',
          }),
          placement: placed ? { sheet: 'A5.0', position: { x: 1, y: 1 } } : null,
        },
      }) as ModelObject;
    const doc = (placed: boolean): ModelDocument => ({ objects: [bubble as ModelObject, detail(placed)] });
    const textsOf = (placed: boolean) =>
      buildDrawingList(doc(placed), V, [], {
        extraItems: (onFloor) =>
          detailCalloutPlanItems(
            onFloor,
            (id) => doc(placed).objects.find((o) => o.id === id)?.data,
            SHEET_ANNOTATION_SCALE,
          ),
      }).items.flatMap((i) =>
        i.kind === 'text' && i.objectId === bubble.id ? [i.text] : [],
      );
    expect(textsOf(false)).toEqual(['1']);
    expect(textsOf(true)).toEqual(['1', 'A5.0']);
  });
});
