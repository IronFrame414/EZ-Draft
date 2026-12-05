// EZD-811 (vault/build/assumptions/EZD-811.md Settled "Plan bubble data": "'{n}' before placement and '{n} / {sheet}'
// after", on the annotation layer): the plan's lazy items draw a detail callout with its detail's number and sheet,
// read from the whole model; a 1/4" paper bubble is 12" of model at the plan's 1/4" = 1'-0" scale.
import { buildDrawingList, type DrawingView, type ModelDocument, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { Objects } from '../../editor/model/patches';
import { planDetailItems } from './details-drawing';

const F1 = '11111111-1111-4111-8111-111111111111';
const DETAIL = '22222222-2222-4222-8222-222222222222';
const CALLOUT = '33333333-3333-4333-8333-333333333333';

describe('EZD-811 plan detail callouts', () => {
  const V = { level: F1, dimensionTextPt: 8, roomHatch: null, roomLabelPt: 10 } as DrawingView;
  const callout = {
    id: CALLOUT,
    type: 'detail_callout',
    data: {
      geometry: { points: [{ x: 60, y: 24 }] },
      level: F1,
      attributes: { kind: 'bubble', detailId: DETAIL },
    },
  } as ModelObject;
  const doc: ModelDocument = { objects: [callout] };
  const model = (sheet: string | null): Objects =>
    new Map([
      [
        DETAIL,
        {
          type: 'detail',
          schemaVersion: 7,
          data: { number: 2, placement: sheet === null ? null : { sheet, position: { x: 1, y: 1 } } },
        },
      ],
    ]);
  const items = (sheet: string | null) =>
    buildDrawingList(doc, V, [], {
      extraItems: (objs, lvl, pt) =>
        planDetailItems(objs, lvl, pt, { circuits: { all: model(sheet) } as never }),
    }).items.filter((i) => i.objectId === CALLOUT);

  it('draws the bubble on the annotation layer with the number, then the sheet once placed', () => {
    const before = items(null);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((i) => i.layer === 'dimensions')).toBe(true);
    expect(before.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['2']);
    expect(before.find((i) => i.kind === 'arc')).toMatchObject({ center: { x: 60, y: 24 }, radius: 12 });
    expect(items('A5.0').flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(['2', 'A5.0']);
  });

  it('without the lazy items no callout is drawn', () => {
    expect(buildDrawingList(doc, V).items.filter((i) => i.objectId === CALLOUT)).toEqual([]);
  });
});
