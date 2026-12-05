// EZD-917 (AC-EZD-917-1; S12 Validation "typed size (W x H x D)"; vault/build/assumptions/EZD-917.md Settled "Tag code
// validation", "Linking and status", "The ghost box for Not in plan", "Flagged in the tag list"). Expected values come
// from EZD-404's board run (test-utils/board-run.ts) laid out by the server's plan reader, and the board's "Back wall
// run · box 3" for SB36 (B15, DW24, SB36 along the base row; the F3 filler is not a box).
import { describe, expect, it } from 'vitest';
import { boardModel, cabId, CAB_RUN } from '../../editor/cabinets/test-utils/board-run';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { supplierPlanOf } from '../../server/supplier-tags/plan';
import {
  boxPlace,
  boxStatuses,
  codeShape,
  ghostBox,
  parseTypedSize,
  selectionOf,
  tagCounts,
  type SupplierTag,
} from './tags';

const plan = supplierPlanOf(modelObjects(boardModel()));
const SB36 = cabId(4);
const B15 = cabId(2);
const W3030 = cabId(8);

const tag = (over: Partial<SupplierTag> & Pick<SupplierTag, 'id' | 'code'>): SupplierTag => ({
  view: 1,
  x: 0.5,
  y: 0.5,
  status: 'unlinked',
  boxId: null,
  ...over,
});

describe('EZD-917 supplier tags (pure)', () => {
  it('a typed size W x H x D, each above 0', () => {
    expect(parseTypedSize('24 x 30 x 12')).toEqual({ width: 24, height: 30, depth: 12 });
    expect(parseTypedSize('36X34.5X24')).toEqual({ width: 36, height: 34.5, depth: 24 });
    expect(parseTypedSize('24 × 30 × 12')).toEqual({ width: 24, height: 30, depth: 12 });
    expect(parseTypedSize('24 x 0 x 12')).toBeNull();
    expect(parseTypedSize('24 x 30')).toBeNull();
    expect(parseTypedSize('B24')).toBeNull();
  });

  it('a code names its row and width: W codes upper, B/DB/SB base', () => {
    expect(codeShape('W1530')).toEqual({ row: 'upper', width: 15 });
    expect(codeShape('sb36')).toEqual({ row: 'base', width: 36 });
    expect(codeShape('24 x 30 x 12')).toEqual({ row: 'upper', width: 24 });
    expect(codeShape('HOOD')).toBeNull();
  });

  it('counts: linked, and flagged = mismatch or not in plan', () => {
    const tags = [
      tag({ id: 'a', code: 'SB36', status: 'linked', boxId: SB36 }),
      tag({ id: 'b', code: 'B21', status: 'mismatch', boxId: cabId(5) }),
      tag({ id: 'c', code: 'W1530', status: 'not_in_plan' }),
      tag({ id: 'd', code: 'B15' }),
    ];
    expect(tagCounts(tags)).toEqual({ linked: 1, flagged: 2 });
    expect(boxStatuses(tags)).toEqual(
      new Map([
        [SB36, 'linked'],
        [cabId(5), 'mismatch'],
      ]),
    );
  });

  it('AC-EZD-917-1 a selected linked tag brings its box; a selected box brings its tag', () => {
    const tags = [tag({ id: 't-sb36', code: 'SB36', status: 'linked', boxId: SB36 }), tag({ id: 't-b15', code: 'B15' })];
    expect(selectionOf(tags, { tagId: 't-sb36', boxId: null })).toEqual({ tagId: 't-sb36', boxId: SB36 });
    expect(selectionOf(tags, { tagId: null, boxId: SB36.toUpperCase() })).toEqual({
      tagId: 't-sb36',
      boxId: SB36.toUpperCase(),
    });
    // An unlinked tag selects alone; a box with no tag selects alone.
    expect(selectionOf(tags, { tagId: 't-b15', boxId: null })).toEqual({ tagId: 't-b15', boxId: null });
    expect(selectionOf(tags, { tagId: null, boxId: B15 })).toEqual({ tagId: null, boxId: B15 });
  });

  it('the plan reads the board run; SB36 sits at "Back wall run · box 3"', () => {
    expect(plan.runs.map((r) => r.id)).toEqual([CAB_RUN]);
    expect(boxPlace(plan, SB36)).toEqual({ run: 'Back wall run', n: 3 });
    expect(boxPlace(plan, W3030)).toEqual({ run: 'Back wall run', n: 2 });
    expect(boxPlace(plan, null)).toBeNull();
  });

  it('the ghost of a not-in-plan W code sits at the box of the nearest linked upper tag, sized by its code', () => {
    const tags = [
      tag({ id: 'w3030', code: 'W3030', status: 'linked', boxId: W3030, x: 0.2, y: 0.3 }),
      tag({ id: 'sb36', code: 'SB36', status: 'linked', boxId: SB36, x: 0.36, y: 0.33 }),
      tag({ id: 'ghost', code: 'W1530', status: 'not_in_plan', x: 0.36, y: 0.31 }),
    ];
    const w3030 = plan.runs[0]!.boxes.find((b) => b.id === W3030)!;
    // The SB36 tag is nearer, but it is a base box; the ghost takes the upper row's W3030 place, 15" wide.
    expect(ghostBox(tags[2]!, tags, plan)).toEqual({
      runId: CAB_RUN,
      row: 'upper',
      x: w3030.x,
      width: 15,
      depth: 12,
      code: 'W1530',
    });
    expect(ghostBox(tags[0]!, tags, plan)).toBeNull();
    // No linked tag of the row yet: no ghost.
    expect(ghostBox(tags[2]!, [tags[1]!, tags[2]!], plan)).toBeNull();
  });
});
