// EZD-909a (AC-EZD-909a-1; S11 Decisions 9; vault/build/assumptions/EZD-909a.md Settled "The tolerance
// contradiction", "Numbers for AC-EZD-909a-1"): the matcher on the EZD-901a fixture pair. Expected changes come from
// fixtures/synthetic/architect-plan-rev.dxf.expected.json `changes` (the generator's declared revision: wall 108 moved
// 6" east, window 200 added, lavatory 10E removed, dim 118 from 15'-0" to 15'-6"), once with handles kept and once
// with every handle stripped. The tolerance is 1/2", below the 6" move. The boundary cases use 03g grid values: a
// move exactly at the tolerance is not a change; 1/64" more is.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { readReferenceEntities, type ReferenceEntity } from '../reference-dxf/convert';
import { diffReferenceEntities, type ReferenceChange } from './diff';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const fixture = (name: string) => new Uint8Array(readFileSync(path.join(repo, 'fixtures/synthetic', name)));
const expected = JSON.parse(
  readFileSync(path.join(repo, 'fixtures/synthetic/architect-plan-rev.dxf.expected.json'), 'utf8'),
) as {
  changes: {
    added: Array<{ handle: string; layer: string; type: string }>;
    removed: Array<{ handle: string; layer: string; type: string }>;
    moved: Array<{ handle: string; layer: string; type: string; byIn: [number, number] }>;
    changed: Array<{ handle: string; layer: string; type: string; from: string; to: string }>;
  };
};

const HALF_INCH = 0.5;

const summary = (changes: ReferenceChange[], kind: ReferenceChange['kind']) =>
  changes
    .filter((c) => c.kind === kind)
    .map((c) => ({ layer: c.layer, type: c.type, old: c.old?.handle ?? null, new: c.new?.handle ?? null }));

describe('EZD-909a reference diff matcher', () => {
  let plan: ReferenceEntity[];
  let rev: ReferenceEntity[];
  let revStripped: ReferenceEntity[];

  beforeAll(async () => {
    plan = (await readReferenceEntities(fixture('architect-plan.dxf'))).entities;
    rev = (await readReferenceEntities(fixture('architect-plan-rev.dxf'))).entities;
    revStripped = (await readReferenceEntities(fixture('architect-plan-rev-nohandles.dxf'))).entities;
  });

  it('reads handles from the kept file and none from the stripped one', () => {
    expect(rev.every((e) => e.handle !== null)).toBe(true);
    expect(revStripped.every((e) => e.handle === null)).toBe(true);
  });

  for (const variant of ['kept', 'stripped'] as const) {
    it(`AC-EZD-909a-1 finds exactly the declared changes with handles ${variant}`, () => {
      const next = variant === 'kept' ? rev : revStripped;
      const { changes, byHandle } = diffReferenceEntities(plan, next, HALF_INCH);
      expect(byHandle).toBe(variant === 'kept');
      const newHandle = (h: string) => (variant === 'kept' ? h : null);
      expect(changes).toHaveLength(4);
      expect(summary(changes, 'added')).toEqual(
        expected.changes.added.map((c) => ({ layer: c.layer, type: c.type, old: null, new: newHandle(c.handle) })),
      );
      expect(summary(changes, 'removed')).toEqual(
        expected.changes.removed.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: null })),
      );
      expect(summary(changes, 'moved')).toEqual(
        expected.changes.moved.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: newHandle(c.handle) })),
      );
      expect(summary(changes, 'changed')).toEqual(
        expected.changes.changed.map((c) => ({ layer: c.layer, type: c.type, old: c.handle, new: newHandle(c.handle) })),
      );
      const move = changes.find((c) => c.kind === 'moved')!;
      const [dx, dy] = expected.changes.moved[0].byIn;
      expect(move.distance).toBeCloseTo(Math.hypot(dx, dy), 9);
      expect(move.direction!.x).toBeCloseTo(dx / Math.hypot(dx, dy), 9);
      expect(move.direction!.y).toBeCloseTo(dy / Math.hypot(dx, dy), 9);
      const change = changes.find((c) => c.kind === 'changed')!;
      expect(change.oldValue).toBe(expected.changes.changed[0].from);
      expect(change.newValue).toBe(expected.changes.changed[0].to);
    });
  }

  it('finds no change between a file and itself', () => {
    expect(diffReferenceEntities(plan, plan, HALF_INCH).changes).toEqual([]);
  });

  it('gives each entity index as its record position in its layer buffer', () => {
    const walls = plan.filter((e) => e.layer === 'A-WALL' && e.space === 0);
    expect(walls.map((e) => e.index)).toEqual(walls.map((_, i) => i));
    const { changes } = diffReferenceEntities(plan, revStripped, HALF_INCH);
    const move = changes.find((c) => c.kind === 'moved')!;
    // 108 is the ninth A-WALL entity (100 to 108), so record 8, in both files.
    expect(move.old!.index).toBe(8);
    expect(move.new!.index).toBe(8);
  });

  describe('the tolerance boundary (03g grid values, inclusive)', () => {
    const line = (x: number, handle: string | null = null): ReferenceEntity => ({
      space: 0,
      layer: 'A-WALL',
      type: 'LINE',
      index: 0,
      handle,
      value: null,
      name: null,
      points: [
        { x, y: 0 },
        { x, y: 96 },
      ],
      shape: [],
      segs: [x, 0, x, 96],
      marks: [],
    });

    for (const handle of [null, 'A1']) {
      const how = handle ? 'by handle' : 'by geometry';
      it(`a move of exactly 1/2" is not a change (${how})`, () => {
        expect(diffReferenceEntities([line(120, handle)], [line(120.5, handle)], HALF_INCH).changes).toEqual([]);
      });
      it(`a move of 1/2" + 1/64" is a move (${how})`, () => {
        const { changes } = diffReferenceEntities([line(120, handle)], [line(120.515625, handle)], HALF_INCH);
        expect(changes.map((c) => c.kind)).toEqual(['moved']);
        expect(changes[0].distance).toBe(0.515625);
        expect(changes[0].direction).toEqual({ x: 1, y: 0 });
      });
    }
  });
});
