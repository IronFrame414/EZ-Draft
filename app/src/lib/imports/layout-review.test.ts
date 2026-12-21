// EZD-3152 (AC-EZD-3152-1, -2): the layout review's corrections and the layout solved again. Expected numbers come
// from the acceptance criteria (10' is 120 in., 8' is 96 in.) and the EZD-3151 rules (opposite sides written 10' and
// 9' are one conflict naming both).
import { describe, expect, it } from 'vitest';
import type { SketchLayout } from '../sketch/sketch-read';
import {
  layoutConfirmBlocked,
  layoutItems,
  layoutSolveInput,
  parseLayoutFix,
  parseLayoutItem,
  readTypedLength,
  solveLayoutReview,
  type LayoutCorrections,
} from './layout-review';

const rectangle = (written: Record<string, [string, number]>): SketchLayout => ({
  corners: [
    { id: 'corner_a', x: 0, y: 0 },
    { id: 'corner_b', x: 100, y: 0 },
    { id: 'corner_c', x: 100, y: 80 },
    { id: 'corner_d', x: 0, y: 80 },
  ],
  walls: [
    { id: 'top', from: 'corner_a', to: 'corner_b' },
    { id: 'right', from: 'corner_b', to: 'corner_c' },
    { id: 'bottom', from: 'corner_c', to: 'corner_d' },
    { id: 'left', from: 'corner_d', to: 'corner_a' },
  ],
  openings: [
    { kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null },
    { kind: 'window', wall: 'right', at: 0.5, widthText: null, widthIn: null },
  ],
  dimensions: Object.entries(written).map(([wall, [text, inches]]) => ({
    text,
    inches,
    measures: { wall },
  })),
});

// The conflicting rectangle of EZD-3151 (opposite sides written 10' and 9'), with its 8' side written too.
const conflicting = layoutItems(
  rectangle({ top: ["10'", 120], right: ["8'", 96], bottom: ["9'", 108] }),
);
const wallOf = (r: ReturnType<typeof solveLayoutReview>, id: string) =>
  r.solved.walls.find((w) => w.id === id)!;

describe('EZD-3152 layoutItems', () => {
  it('gives every item a short id of its own and rewrites the names inside to them', () => {
    const items = layoutItems(rectangle({ top: ["10'", 120] }));
    expect(items.map((i) => i.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'w1', 'w2', 'w3', 'w4', 'o1', 'o2', 'd1']);
    expect(items.find((i) => i.id === 'w1')).toEqual({
      id: 'w1',
      type: 'layout_wall',
      number: 1,
      from: 'c1',
      to: 'c2',
    });
    expect(items.find((i) => i.id === 'o1')).toMatchObject({ wall: 'w1', kind: 'door' });
    expect(items.find((i) => i.id === 'd1')).toMatchObject({ measures: { wall: 'w1' }, text: "10'" });
    // Stored and read back unchanged.
    expect(items.map((i) => parseLayoutItem(JSON.parse(JSON.stringify(i))))).toEqual(items);
  });
});

describe('EZD-3152 solveLayoutReview', () => {
  it("AC-EZD-3152-1: the conflict blocks Confirm; typing 10' on the wall written 9' solves again and empties the list", () => {
    const before = solveLayoutReview(conflicting, {});
    expect(before.unresolved).toEqual([
      { kind: 'conflict', walls: ['w1', 'w3'], dimensions: ["10'", "9'"] },
    ]);
    expect(layoutConfirmBlocked(before)).toBe(true);

    const typed = readTypedLength("10'");
    expect(typed).toEqual({ ok: true, fix: { lengthIn: 120, text: "10'" } });
    if (!typed.ok) return;
    const after = solveLayoutReview(conflicting, { w3: { deleted: false, fix: typed.fix } });
    expect(after.unresolved).toEqual([]);
    expect(layoutConfirmBlocked(after)).toBe(false);
    expect(wallOf(after, 'w3')).toMatchObject({ lengthIn: 120, source: 'written', dimension: "10'" });
    expect(wallOf(after, 'w4').source).toBe('computed');
    expect(wallOf(after, 'w4').lengthIn).toBeCloseTo(96, 9);
  });

  it('AC-EZD-3152-2: typing a length on an estimated wall marks it written', () => {
    // Only the 10' top is written: the 8' sides cannot be fixed by the loop, so both are estimated.
    const items = layoutItems(rectangle({ top: ["10'", 120] }));
    const before = solveLayoutReview(items, {});
    expect(wallOf(before, 'w2').source).toBe('estimated');
    expect(before.unresolved).toEqual([
      { kind: 'missing_dimension', wall: 'w2' },
      { kind: 'missing_dimension', wall: 'w4' },
    ]);
    const typed = readTypedLength("8'");
    if (!typed.ok) throw new Error('8 feet should read');
    expect(typed.fix.lengthIn).toBe(96);
    const after = solveLayoutReview(items, { w2: { deleted: false, fix: typed.fix } });
    expect(wallOf(after, 'w2')).toMatchObject({ lengthIn: 96, source: 'written' });
    expect(wallOf(after, 'w4').source).toBe('computed');
    expect(after.unresolved).toEqual([]);
  });

  it('AC-EZD-3152-2: a typed value that is not feet and inches is refused with the length message', () => {
    expect(readTypedLength('ten feet')).toEqual({ ok: false, messageKey: 'office.length.refused' });
    expect(readTypedLength('')).toEqual({ ok: false, messageKey: 'office.length.refused' });
    expect(readTypedLength('0')).toEqual({ ok: false, messageKey: 'office.length.refused' });
    expect(readTypedLength(`12'6`)).toEqual({ ok: true, fix: { lengthIn: 150, text: `12'6` } });
    expect(readTypedLength('34 1/2')).toEqual({ ok: true, fix: { lengthIn: 34.5, text: '34 1/2' } });
  });

  it('a typed length replaces the read dimensions of that wall, including a span between its corners', () => {
    const read = rectangle({ top: ["10'", 120] });
    read.dimensions.push({ text: "11'", inches: 132, measures: { from: 'corner_b', to: 'corner_a' } });
    const items = layoutItems(read);
    // Two written lengths on one wall are a conflict until one is typed.
    expect(solveLayoutReview(items, {}).unresolved.some((u) => u.kind === 'conflict')).toBe(true);
    const input = layoutSolveInput(items, { w1: { deleted: false, fix: { lengthIn: 126, text: "10'6" } } });
    expect(input.dimensions).toEqual([{ text: "10'6", inches: 126, measures: { wall: 'w1' } }]);
  });

  it('deleting a wall takes its openings and dimensions with it; deleting an opening removes only it', () => {
    const corrections: LayoutCorrections = {
      w1: { deleted: true, fix: null },
      o2: { deleted: true, fix: null },
    };
    const input = layoutSolveInput(conflicting, corrections);
    expect(input.walls.map((w) => w.id)).toEqual(['w2', 'w3', 'w4']);
    expect(input.openings).toEqual([]);
    expect(input.dimensions.map((d) => d.text)).toEqual(["8'", "9'"]);
    const r = solveLayoutReview(conflicting, corrections);
    expect(r.solved.walls.map((w) => w.id)).toEqual(['w2', 'w3', 'w4']);
    expect(r.unplaced).toEqual([]);
  });

  it("changing an opening's kind is what the solved layout carries", () => {
    const r = solveLayoutReview(conflicting, { o1: { deleted: false, fix: { kind: 'cased_opening' } } });
    expect(r.solved.openings.map((o) => o.kind)).toEqual(['cased_opening', 'window']);
  });

  it('an overall span no single wall joins is a note and does not block Confirm', () => {
    const read = rectangle({ top: ["10'", 120], right: ["8'", 96] });
    read.dimensions.push({ text: "18'", inches: 216, measures: { from: 'corner_a', to: 'corner_c' } });
    const r = solveLayoutReview(layoutItems(read), {});
    expect(r.unplaced).toEqual(["18'"]);
    expect(r.unresolved).toEqual([]);
    expect(layoutConfirmBlocked(r)).toBe(false);
  });

  it('every wall deleted leaves nothing to confirm', () => {
    const all: LayoutCorrections = Object.fromEntries(
      ['w1', 'w2', 'w3', 'w4'].map((id) => [id, { deleted: true, fix: null }]),
    );
    expect(layoutConfirmBlocked(solveLayoutReview(conflicting, all))).toBe(true);
  });
});

describe('EZD-3152 parseLayoutFix', () => {
  const wall = conflicting.find((i) => i.id === 'w1')!;
  const opening = conflicting.find((i) => i.id === 'o1')!;
  it('keeps a fix that fits its item and drops one that does not', () => {
    expect(parseLayoutFix(wall, { lengthIn: 120, text: "10'" })).toEqual({ lengthIn: 120, text: "10'" });
    expect(parseLayoutFix(wall, { kind: 'door' })).toBeNull();
    expect(parseLayoutFix(opening, { kind: 'window' })).toEqual({ kind: 'window' });
    expect(parseLayoutFix(opening, { kind: 'garage' })).toBeNull();
    expect(parseLayoutFix(wall, { lengthIn: -1, text: 'x' })).toBeNull();
  });
});
