// EZD-2035 (AC-EZD-2035-3 "The elevation keeps a section callout linked to the new detail, '{n}' before placement and
// '{n} / {sheet}' after (as EZD-811)"; Q-0914 "B"): a section callout cut from an elevation is stored in wall terms,
// drawn on its elevation and never on the plan.
import { describe, expect, it } from 'vitest';
import { SHEET_ANNOTATION_SCALE } from '../dimensions/items';
import { detailCalloutDataSchema, type ModelObject } from '../schema';
import { detailCalloutElevationItems, detailCalloutPlanItems, isElevationCalloutOf } from './callout-drawing';

const LEVEL = '00000000-0000-4000-8000-000000000001';
const DETAIL = '00000000-0000-4000-8000-000000000002';
const WALL = '00000000-0000-4000-8000-000000000005';

const cut = {
  id: '00000000-0000-4000-8000-000000000003',
  type: 'detail_callout',
  data: {
    geometry: {
      points: [
        { x: 30, y: 60 },
        { x: 30, y: 10 },
      ],
    },
    level: LEVEL,
    attributes: { kind: 'section', detailId: DETAIL, elevation: { wallId: WALL, side: 'left' } },
  },
} as ModelObject;

const texts = (items: ReturnType<typeof detailCalloutElevationItems>) =>
  items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));

describe('EZD-2035 elevation section callouts', () => {
  it('the stored callout names its wall face; only a section may', () => {
    expect(detailCalloutDataSchema.safeParse(cut.data).success).toBe(true);
    const bubble = {
      ...(cut.data as object),
      geometry: { points: [{ x: 30, y: 60 }] },
      attributes: { kind: 'bubble', detailId: DETAIL, elevation: { wallId: WALL, side: 'left' } },
    };
    expect(detailCalloutDataSchema.safeParse(bubble).success).toBe(false);
    const badSide = {
      ...(cut.data as object),
      attributes: { kind: 'section', detailId: DETAIL, elevation: { wallId: WALL, side: 'top' } },
    };
    expect(detailCalloutDataSchema.safeParse(badSide).success).toBe(false);
  });

  it('is not drawn on the plan', () => {
    expect(detailCalloutPlanItems([cut], () => ({ number: 4, placement: null }), SHEET_ANNOTATION_SCALE)).toEqual([]);
  });

  it('is drawn on its own face only, at the frame x of its distance along the wall, reading "{n}" then "{n} / {sheet}"', () => {
    if (cut.type !== 'detail_callout') throw new Error('type');
    expect(isElevationCalloutOf(cut.data, { wallId: WALL.toUpperCase(), side: 'left' })).toBe(true);
    expect(isElevationCalloutOf(cut.data, { wallId: WALL, side: 'right' })).toBe(false);
    const x = (s: number) => 120 - s;
    const items = detailCalloutElevationItems([cut], { wallId: WALL, side: 'left' }, x, () => ({ number: 4, placement: null }), SHEET_ANNOTATION_SCALE);
    expect(texts(items)).toEqual(['4']);
    const arc = items.find((i) => i.kind === 'arc');
    expect(arc?.kind === 'arc' ? arc.center : null).toEqual({ x: 90, y: 60 });
    const placed = detailCalloutElevationItems(
      [cut],
      { wallId: WALL, side: 'left' },
      x,
      () => ({ number: 4, placement: { sheet: 'A5.0' } }),
      SHEET_ANNOTATION_SCALE,
    );
    expect(texts(placed)).toEqual(['4', 'A5.0']);
    expect(detailCalloutElevationItems([cut], { wallId: WALL, side: 'right' }, x, () => null, SHEET_ANNOTATION_SCALE)).toEqual([]);
  });
});
