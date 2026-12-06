// EZD-919 comparison table (S12 Controls "Comparison table: Code, Width, Face, Finish, Order line"; S12 Validation
// "Plan vs report compare on code, width, face, finish"; Decisions 9; vault/build/assumptions/EZD-919.md Settled
// "Comparison rows", "A report line pair", "Review pill"). Expected values come from the Settled rows and board S12:
// SB36 #7 "FD + 2 doors", "Shaker, White" against the SB36 box agrees on every row; B18 + F3 (#9, #10) against the B21
// box differs on the code and is "same 21" overall"; widths compare at 1/64"; finish ignores case and spaces; an
// unmapped face shows no layout and is not a mismatch.
import { describe, expect, it } from 'vitest';
import {
  compareTag,
  faceLayoutOf,
  fillerLineOf,
  openMismatches,
  type CompareData,
  type OrderLine,
} from './compare';
import type { PlanBox, SupplierTag } from './tags';

const REPORT = 'e0000000-0000-4000-8000-000000000001';
const line = (lineNo: number, code: string, width: number | null, extra: Partial<OrderLine> = {}): OrderLine => ({
  id: `line-${lineNo}`,
  sourceFileId: REPORT,
  lineNo,
  code,
  width,
  face: null,
  finish: null,
  ...extra,
});
const box = (id: string, code: string, width: number, extra: Partial<PlanBox> = {}): PlanBox => ({
  id,
  code,
  row: 'base',
  isBox: true,
  appliance: false,
  x: 0,
  width,
  depth: 24,
  height: 34.5,
  faceLayout: 'false_drawer_doors_2',
  finish: 'Shaker, White',
  ...extra,
});
const tag = (id: string, code: string, status: SupplierTag['status'], boxId: string | null): SupplierTag => ({
  id,
  view: 1,
  x: 0.5,
  y: 0.5,
  code,
  status,
  boxId,
});

describe('EZD-919 face text', () => {
  it('maps the board faces and leaves unknown text unmapped', () => {
    expect(faceLayoutOf('FD + 2 doors')).toBe('false_drawer_doors_2');
    expect(faceLayoutOf('fd+2 Doors')).toBe('false_drawer_doors_2');
    expect(faceLayoutOf('2 doors')).toBe('doors_2');
    expect(faceLayoutOf('Glass doors, lit')).toBeNull();
    expect(faceLayoutOf(null)).toBeNull();
  });
});

describe('EZD-919 comparison', () => {
  const sb36 = box('box-sb36', 'SB36', 36);

  it('SB36 #7 against the SB36 box: every row agrees, the order line row is not compared', () => {
    const l = line(7, 'SB36', 36, { face: 'FD + 2 doors', finish: 'shaker,  white' });
    const c = compareTag(tag('t1', 'SB36', 'linked', 'box-sb36'), l, [l], { box: sb36, next: null });
    expect(c.mismatch).toBe(false);
    expect(c.rows.map((r) => [r.key, r.ok])).toEqual([
      ['code', true],
      ['width', true],
      ['face', true],
      ['finish', true],
      ['order_line', null],
    ]);
    expect(c.rows[4]).toMatchObject({ report: 7 });
  });

  it('widths within 1/64" agree; 1/32" apart differ', () => {
    const near = line(7, 'SB36', 36 + 1 / 64);
    expect(compareTag(tag('t1', 'SB36', 'linked', 'b'), near, [near], { box: sb36, next: null }).rows[1]!.ok).toBe(true);
    const far = line(7, 'SB36', 36 + 1 / 32);
    const c = compareTag(tag('t1', 'SB36', 'linked', 'b'), far, [far], { box: sb36, next: null });
    expect(c.rows[1]!.ok).toBe(false);
    expect(c.mismatch).toBe(true);
  });

  it('a different finish is a mismatch; an unmapped face is not compared', () => {
    const l = line(7, 'SB36', 36, { face: 'Glass doors', finish: 'Shaker, Gray' });
    const c = compareTag(tag('t1', 'SB36', 'linked', 'b'), l, [l], { box: sb36, next: null });
    expect(c.rows[2]).toMatchObject({ key: 'face', report: null, reportText: 'Glass doors', ok: null });
    expect(c.rows[3]).toMatchObject({ key: 'finish', ok: false });
    expect(c.mismatch).toBe(true);
  });

  it('B18 + F3 (#9, #10) against the B21 box: code differs, same 21" overall', () => {
    const lines = [line(9, 'B18', 18), line(10, 'F3', 3)];
    expect(fillerLineOf(lines[0]!, lines)).toBe(lines[1]);
    const c = compareTag(tag('t2', 'B18', 'mismatch', 'box-b21'), lines[0]!, lines, {
      box: box('box-b21', 'B21', 21),
      next: null,
    });
    expect(c.rows[0]).toMatchObject({ key: 'code', report: 'B18 + F3', plan: 'B21', ok: false });
    expect(c.rows[1]).toMatchObject({ key: 'width', report: 21, plan: 21, ok: true });
    expect(c.sameOverall).toBe(true);
    expect(c.mismatch).toBe(true);
  });

  it('after Update plan to match, B18 then its F3 filler in the plan agree with the pair B18 + F3', () => {
    const lines = [line(9, 'B18', 18, { face: '2 doors' }), line(10, 'F3', 3)];
    const c = compareTag(tag('t2', 'B18', 'linked', 'box-b21'), lines[0]!, lines, {
      box: box('box-b21', 'B18', 18, { faceLayout: 'doors_2' }),
      next: box('filler', 'F3', 3, { isBox: false, faceLayout: null }),
    });
    expect(c.rows[0]).toMatchObject({ report: 'B18 + F3', plan: 'B18 + F3', ok: true });
    expect(c.rows[1]).toMatchObject({ report: 21, plan: 21, ok: true });
    expect(c.mismatch).toBe(false);
  });

  it('a filler line that does not directly follow is not paired', () => {
    const lines = [line(9, 'B18', 18), line(11, 'F3', 3)];
    expect(fillerLineOf(lines[0]!, lines)).toBeNull();
  });

  it('open mismatches leave out flagged (kept) tags and unlinked tags, and keep not-in-plan tags', () => {
    const l9 = line(9, 'B18', 18);
    const l14 = line(14, 'W1530', 15);
    const data: CompareData = {
      lines: [l9, l14],
      tagLines: { t2: l9.id, t3: l14.id },
      flags: {},
      supplierEmail: true,
    };
    const boxes = new Map([['box-b21', { box: box('box-b21', 'B21', 21), next: null }]]);
    const tags = [
      tag('t1', 'B15', 'unlinked', null),
      tag('t2', 'B18', 'mismatch', 'box-b21'),
      tag('t3', 'W1530', 'not_in_plan', null),
    ];
    expect(openMismatches(tags, data, boxes).map((m) => m.tag.id)).toEqual(['t2', 't3']);
    expect(
      openMismatches(tags, { ...data, flags: { t2: '2026-12-05T10:00:00Z' } }, boxes).map((m) => m.tag.id),
    ).toEqual(['t3']);
  });
});
