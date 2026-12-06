// EZD-919 AC-EZD-919-1 "Update plan to match swaps the box and refreshes the fit chip" (vault/build/assumptions/
// EZD-919.md Settled "Numbers for tests", "Update plan to match", "A report line pair"). Expected values come from the
// Settled rows and EZD-404's board run (test-utils/board-run.ts): F3 (1/2" scribe) + B15 + DW24 + SB36 + B18 + B21 =
// 117" on a 117 1/2" wall, green.
// (a) Order lines #9 B18 (18") and #10 F3 for the B21 box: B18 and F3 replace B21, the run stays 117", the chip green.
// (b) Order line B24 (24") for the B21 box: the run is 120", 2 1/2" over the 117 1/2" wall, the chip amber.
import { describe, expect, it } from 'vitest';
import { boardModel, cabId, CAB_RUN } from '../../editor/cabinets/test-utils/board-run';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import type { OrderLine } from '../../lib/supplier/compare';
import { supplierPlanOf } from './plan';
import { applyPlanUpdate, planUpdateFor } from './update-plan';

const B21 = cabId(6);
const FILLER = 'f0000000-0000-4000-8000-000000000001';
const REPORT = 'e0000000-0000-4000-8000-000000000001';

const line = (lineNo: number, code: string, width: number | null, extra: Partial<OrderLine> = {}): OrderLine => ({
  id: `d0000000-0000-4000-8000-${String(lineNo).padStart(12, '0')}`,
  sourceFileId: REPORT,
  lineNo,
  code,
  width,
  face: null,
  finish: null,
  ...extra,
});

const seqs = new Map([
  [B21.toLowerCase(), 4],
  [CAB_RUN.toLowerCase(), 7],
]);

describe('EZD-919 Update plan to match', () => {
  it('the board run fits before any update: run 117" on the 117 1/2" wall, green', () => {
    const plan = supplierPlanOf(modelObjects(boardModel()));
    expect(plan.runs[0]!.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5, scribe: 0.5 });
  });

  it('AC-EZD-919-1 (a) line B18 + F3 for the B21 box: B18 and F3 replace B21, run 117", chip stays green', () => {
    const objects = modelObjects(boardModel());
    const r = planUpdateFor({
      objects,
      seqs,
      boxId: B21,
      line: line(9, 'B18', 18, { face: '2 doors', finish: 'Shaker, White' }),
      filler: line(10, 'F3', 3),
      newId: () => FILLER,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update).toMatchObject({ boxId: B21, fillerId: FILLER });
    // The box keeps its id and seq base; the filler is new (base 0); the run is saved at its seq.
    expect(r.update.changes.map((c) => [c.id, c.baseSeq])).toEqual([
      [B21, 4],
      [FILLER, 0],
      [CAB_RUN, 7],
    ]);
    const box = r.update.changes[0]!;
    expect(box.deleted).toBe(false);
    if (box.deleted) return;
    expect(box.data.attributes).toMatchObject({
      code: 'B18',
      boxType: 'base',
      width: 18,
      depth: 24,
      height: 34.5,
      faceLayout: 'doors_2',
      finish: 'Shaker, White',
    });
    const filler = r.update.changes[1]!;
    if (filler.deleted) return;
    expect(filler.type).toBe('cabinet_filler');
    expect(filler.data.attributes).toMatchObject({ code: 'F3', width: 3, depth: 24, height: 34.5, scribe: 0 });

    const plan = supplierPlanOf(applyPlanUpdate(objects, r.update));
    const run = plan.runs[0]!;
    expect(run.boxes.filter((b) => b.row === 'base').map((b) => b.code)).toEqual([
      'F3',
      'B15',
      'DW24',
      'SB36',
      'B18',
      'B18',
      'F3',
    ]);
    expect(run.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5 });
  });

  it('AC-EZD-919-1 (b) line B24 for the B21 box: run 120", 2 1/2" over wall 117 1/2", chip amber', () => {
    const objects = modelObjects(boardModel());
    const r = planUpdateFor({ objects, seqs, boxId: B21, line: line(9, 'B24', 24), filler: null, newId: () => FILLER });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update.changes).toHaveLength(1);
    expect(r.update.fillerId).toBeNull();
    const run = supplierPlanOf(applyPlanUpdate(objects, r.update)).runs[0]!;
    expect(run.boxes.find((b) => b.id === B21)).toMatchObject({ code: 'B24', width: 24 });
    expect(run.fit).toMatchObject({ fits: false, total: 120, wallLength: 117.5, gap: -2.5 });
  });

  it('a box that is not in the model is refused', () => {
    const r = planUpdateFor({
      objects: modelObjects(boardModel()),
      seqs,
      boxId: FILLER,
      line: line(9, 'B24', 24),
      filler: null,
      newId: () => FILLER,
    });
    expect(r).toEqual({ ok: false, code: 'box_not_found' });
  });
});
