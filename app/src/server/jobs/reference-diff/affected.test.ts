// EZD-909a (phase-09 EZD-909a "a markup or model object is affected when it was snapped to a changed entity or lies
// within the tolerance of it"; vault/build/assumptions/EZD-909a.md Settled "Affected"): which markups and model
// objects sit on changed areas of the EZD-901a fixture pair. Positions are worked by hand from the generator's
// coordinates (scripts/fixtures/generate-architect.mjs): partition 108 runs x 120 to 124, y 6 to 100 (moved to 126
// to 130); lavatory 10E (removed) is a 20" x 24" box around (30, 140), x 20 to 40, y 128 to 152; window 200 (added)
// runs x 237, y 40 to 100. Tolerance 1/2".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { readReferenceEntities, type ReferenceEntity } from '../reference-dxf/convert';
import { markAffected, markupShapes, objectShapes, shapesOf } from './affected';
import { diffReferenceEntities } from './diff';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const fixture = (name: string) => new Uint8Array(readFileSync(path.join(repo, 'fixtures/synthetic', name)));

describe('EZD-909a affected markups and model objects', () => {
  let plan: ReferenceEntity[];
  let rev: ReferenceEntity[];

  beforeAll(async () => {
    plan = (await readReferenceEntities(fixture('architect-plan.dxf'))).entities;
    rev = (await readReferenceEntities(fixture('architect-plan-rev.dxf'))).entities;
  });

  const run = (markups: Array<{ id: string; kind: string; geometry: unknown }>, objects: Array<{ id: string; type: string; data: unknown }>, alignment: { offset_x: number; offset_y: number; rotation_deg: number } | null = null) =>
    markAffected({
      changes: diffReferenceEntities(plan, rev, 0.5).changes,
      oldEntities: plan,
      newEntities: rev,
      markups: markups.map((m) => ({ id: m.id, shapes: markupShapes(m.kind, m.geometry, 1) })),
      objects: objects.map((o) => ({ id: o.id, shapes: objectShapes(o.type, o.data, alignment) })),
      toleranceIn: 0.5,
    });

  it('flags a comment 1/4" from the old partition face and not one in open floor', () => {
    const r = run(
      [
        { id: 'near', kind: 'comment', geometry: { kind: 'comment', at: { x: 124.25, y: 50 } } },
        { id: 'far', kind: 'comment', geometry: { kind: 'comment', at: { x: 180, y: 150 } } },
      ],
      [],
    );
    expect(r.markupIds).toEqual(['near']);
    const moved = r.changes.find((c) => c.kind === 'moved')!;
    expect(moved.markupIds).toEqual(['near']);
  });

  it('flags a comment exactly 1/2" from the new partition face and not one 1/2" + 1/64" away', () => {
    const r = run(
      [
        { id: 'at', kind: 'comment', geometry: { at: { x: 130.5, y: 50 } } },
        { id: 'past', kind: 'comment', geometry: { at: { x: 130.515625, y: 50 } } },
      ],
      [],
    );
    expect(r.markupIds).toEqual(['at']);
  });

  it('flags a cloud whose box side crosses the removed lavatory', () => {
    const r = run([{ id: 'cloud', kind: 'cloud', geometry: { a: { x: 36, y: 148 }, b: { x: 50, y: 160 } } }], []);
    const removed = r.changes.find((c) => c.kind === 'removed')!;
    expect(removed.markupIds).toEqual(['cloud']);
  });

  it('flags a model wall on the moved partition through the alignment, not a fixture in open floor', () => {
    // Aligned 12" east and 6" south: file (126, 6)-(126, 100) is plan (138, 0)-(138, 94).
    const r = run(
      [],
      [
        { id: 'wall', type: 'wall', data: { geometry: { start: { x: 138, y: 0 }, end: { x: 138, y: 94 } } } },
        { id: 'sink', type: 'fixture', data: { geometry: { center: { x: 192, y: 144 }, axis: { x: 1, y: 0 } } } },
      ],
      { offset_x: 12, offset_y: -6, rotation_deg: 0 },
    );
    expect(r.objectIds).toEqual(['wall']);
    const moved = r.changes.find((c) => c.kind === 'moved')!;
    expect(moved.objectIds).toEqual(['wall']);
  });

  it('reads places from stored geometry, skipping directions', () => {
    const s = shapesOf({ center: { x: 1, y: 2 }, axis: { x: 1, y: 0 }, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }] }, true);
    expect(s.points).toEqual([{ x: 1, y: 2 }, { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }]);
    expect(s.segments).toHaveLength(3);
  });
});
