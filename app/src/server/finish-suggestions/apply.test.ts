// EZD-920 (Q-0785 "Confirm and apply also sets it on the cabinets linked to that rendering"; vault/build/assumptions/
// EZD-920.md Settled "Confirm and apply": "Door style and colour set catalogItemId on the boxes linked to tags on that
// rendering (EZD-917); counter sets materialItemId on the countertop pieces over those boxes; hardware has no model
// field"; assumptions EZD-1001c "Cabinets catalogItemId; countertops materialItemId"). Board S04 back wall run
// (board-run.ts: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21); the tags of the rendering link SB36 and B18.
import { traceCountertops, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, cabId } from '../../editor/cabinets/test-utils/board-run';
import { finishApplyFor } from './apply';

const ITEM = '0f6b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d';
const TOP = 'd0000000-0000-4000-8000-000000000001';
const FAR_TOP = 'd0000000-0000-4000-8000-000000000002';
const linkedIds = [cabId(4), cabId(5)];

function withTops(): ModelObject[] {
  const objects = modelObjects(boardModel());
  const [piece] = traceCountertops(objects, CAB_FLOOR, { standard: 1.5, againstWall: 0 });
  const far = {
    ...piece!,
    geometry: { outline: piece!.geometry.outline.map((p) => ({ x: p.x, y: p.y - 200 })) },
    attributes: { ...piece!.attributes, label: 'B' },
  };
  return [
    ...objects,
    { id: TOP, type: 'countertop_piece', data: piece! } as ModelObject,
    { id: FAR_TOP, type: 'countertop_piece', data: far } as ModelObject,
  ];
}

describe('EZD-920 Confirm and apply changes', () => {
  it('door style sets catalogItemId on the 2 linked boxes only, at their seqs', () => {
    const r = finishApplyFor({
      objects: modelObjects(boardModel()),
      seqs: new Map([[cabId(4), 7]]),
      linkedIds,
      kind: 'door_style',
      itemId: ITEM,
    });
    expect(r.cabinets).toBe(2);
    expect(r.changes.map((c) => [c.id, c.baseSeq])).toEqual([
      [cabId(4), 7],
      [cabId(5), 0],
    ]);
    for (const c of r.changes) {
      if (c.deleted) throw new Error('no deletes');
      expect((c.data.attributes as { catalogItemId: unknown }).catalogItemId).toBe(ITEM);
      expect((c.data.attributes as { code: unknown }).code).toBeTypeOf('string');
    }
  });

  it('colour does the same; a box that already carries the item counts but is not changed', () => {
    const once = finishApplyFor({
      objects: modelObjects(boardModel()),
      seqs: new Map(),
      linkedIds,
      kind: 'color',
      itemId: ITEM,
    });
    const after = modelObjects(boardModel()).map((o) => {
      const c = once.changes.find((x) => x.id === o.id && !x.deleted);
      return c && !c.deleted ? ({ ...o, data: c.data } as unknown as ModelObject) : o;
    });
    const again = finishApplyFor({ objects: after, seqs: new Map(), linkedIds, kind: 'color', itemId: ITEM });
    expect(again).toEqual({ changes: [], cabinets: 2 });
  });

  it('counter sets materialItemId on the top over the linked boxes, not on a top elsewhere', () => {
    const r = finishApplyFor({ objects: withTops(), seqs: new Map(), linkedIds, kind: 'counter', itemId: ITEM });
    expect(r.changes.map((c) => c.id)).toEqual([TOP]);
    const c = r.changes[0]!;
    if (c.deleted) throw new Error('no deletes');
    expect((c.data.attributes as { materialItemId: unknown }).materialItemId).toBe(ITEM);
    expect(r.cabinets).toBe(2);
  });

  it('hardware changes nothing; no linked box changes nothing', () => {
    expect(finishApplyFor({ objects: withTops(), seqs: new Map(), linkedIds, kind: 'hardware', itemId: ITEM })).toEqual({
      changes: [],
      cabinets: 0,
    });
    expect(finishApplyFor({ objects: withTops(), seqs: new Map(), linkedIds: [], kind: 'counter', itemId: ITEM })).toEqual({
      changes: [],
      cabinets: 0,
    });
  });
});
