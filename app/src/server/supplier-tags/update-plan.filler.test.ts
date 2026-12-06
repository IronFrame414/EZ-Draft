// EZD-919 AC-EZD-919-1 "Update plan to match swaps the box and refreshes the fit chip", for a box that is already
// followed by the line's filler (vault/build/assumptions/EZD-919.md Settled "A report line pair", "Numbers for tests";
// Open "Update plan to match on a box already followed by the filler"). The plan side of a pair B18 + F3 is the box and
// the filler after it, so the update changes that pair in place: one F3, the same run total, and a repeated update
// changes nothing. Expected numbers: the board run with B18 + F3 in place of B21 is 117" on the 117 1/2" wall, green.
import { describe, expect, it } from 'vitest';
import { boardModel, cabId, CAB_RUN } from '../../editor/cabinets/test-utils/board-run';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import type { OrderLine } from '../../lib/supplier/compare';
import { supplierPlanOf } from './plan';
import { applyPlanUpdate, planUpdateFor } from './update-plan';

const B21 = cabId(6);
const FILLER = 'f0000000-0000-4000-8000-000000000001';
const SECOND = 'f0000000-0000-4000-8000-000000000002';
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
// After the first update saved: the box, the new filler and the run each carry a later seq.
const seqsAfter = new Map([
  [B21.toLowerCase(), 8],
  [FILLER.toLowerCase(), 8],
  [CAB_RUN.toLowerCase(), 8],
]);

const baseCodes = (objects: ReturnType<typeof modelObjects>) =>
  supplierPlanOf(objects)
    .runs[0]!.boxes.filter((b) => b.row === 'base')
    .map((b) => b.code);

/** The board run after B18 + F3 replaced B21: ... B18, B18, F3. */
function pairPlan() {
  const objects = modelObjects(boardModel());
  const r = planUpdateFor({
    objects,
    seqs,
    boxId: B21,
    line: line(9, 'B18', 18, { finish: 'Shaker, White' }),
    filler: line(10, 'F3', 3),
    newId: () => FILLER,
  });
  if (!r.ok) throw new Error(r.code);
  return applyPlanUpdate(objects, r.update);
}

describe('EZD-919 Update plan to match on a box already followed by the filler', () => {
  it('AC-EZD-919-1 plan B18 + F3 with a finish mismatch: one F3 is kept, the run stays 117" and green', () => {
    const objects = pairPlan();
    let made = 0;
    const r = planUpdateFor({
      objects,
      seqs: seqsAfter,
      boxId: B21,
      line: line(9, 'B18', 18, { finish: 'Shaker, Gray' }),
      filler: line(10, 'F3', 3),
      newId: () => {
        made += 1;
        return SECOND;
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // The box and the filler after it are saved at their own seqs; no new object, no run change.
    expect(made).toBe(0);
    expect(r.update.fillerId).toBe(FILLER);
    expect(r.update.changes.map((c) => [c.id, c.deleted ? null : c.type, c.baseSeq])).toEqual([
      [B21, 'cabinet_box', 8],
      [FILLER, 'cabinet_filler', 8],
    ]);
    const filler = r.update.changes[1]!;
    if (filler.deleted) throw new Error('filler deleted');
    expect(filler.data.attributes).toMatchObject({
      code: 'F3',
      width: 3,
      depth: 24,
      height: 34.5,
      scribe: 0,
      catalogItemId: null,
      finish: 'Shaker, Gray',
    });
    const after = applyPlanUpdate(objects, r.update);
    expect(baseCodes(after)).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B18', 'F3']);
    const run = supplierPlanOf(after).runs[0]!;
    expect(run.boxes.find((b) => b.id === B21)).toMatchObject({ code: 'B18', width: 18, finish: 'Shaker, Gray' });
    expect(run.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5 });
  });

  it('a second update with the same lines changes nothing', () => {
    const objects = pairPlan();
    const r = planUpdateFor({
      objects,
      seqs: seqsAfter,
      boxId: B21,
      line: line(9, 'B18', 18, { finish: 'Shaker, White' }),
      filler: line(10, 'F3', 3),
      newId: () => SECOND,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update.changes.some((c) => !c.deleted && c.type === 'cabinet_run')).toBe(false);
    const after = applyPlanUpdate(objects, r.update);
    const byId = (list: typeof objects) => [...list].sort((x, y) => x.id.localeCompare(y.id));
    expect(byId(after)).toEqual(byId(objects));
    expect(supplierPlanOf(after).runs[0]!.fit).toMatchObject({ fits: true, total: 117, wallLength: 117.5 });
  });

  it('a filler with another code after the box is not the pair: the line filler is added after the box', () => {
    const objects = pairPlan();
    const r = planUpdateFor({
      objects,
      seqs: seqsAfter,
      boxId: B21,
      line: line(9, 'B18', 18),
      filler: line(10, 'F6', 6),
      newId: () => SECOND,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update.fillerId).toBe(SECOND);
    expect(baseCodes(applyPlanUpdate(objects, r.update))).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B18', 'F6', 'F3']);
  });
});
