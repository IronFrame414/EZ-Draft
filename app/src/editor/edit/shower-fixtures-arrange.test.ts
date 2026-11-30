// EZD-2044 (Q-0923; AC-EZD-2044-5 "stays attached to its wall ... placed only on a wall"; vault/build/assumptions/
// EZD-2044.md): Mirror and saved groups keep a shower head on a wall. Expected values worked by hand: wall uid(1) runs
// (0,0) to (120,0), 4.5" thick centred on its line (left face y = 2.25); the head is a 6" circle on its left face, its
// centre 3" off the face at (30, 5.25), axis (-1, 0). Mirroring the wall with the head flips about x = 60 (the wall's
// box): the wall stays (0,0) to (120,0) and the head lands at (90, 5.25), still on the left face, axis (-1, 0).
import { CURRENT_SCHEMA_VERSION, NO_NUMBERS, parseStoredObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { Change } from '../model/patches';
import { fixtureChoice, placeFixture } from '../tools/fixture-tool';
import { looseOn } from '../tools/model-changes';
import {
  applyChanges,
  baseObjects,
  F1,
  idSeq,
  objs as wallsAndOpenings,
  uid,
  withWalls,
} from '../tools/test-utils/fixtures';
import {
  mirrorChanges,
  placeSavedGroup,
  savedGroupPayload,
  type ArrangeResult,
} from './arrange-changes';

const pt = (x: number, y: number): Point => ({ x, y });
const W = uid(1);
const SH = uid(100);

const WALL = () => withWalls(baseObjects(), 1, [pt(0, 0), pt(120, 0)], false, 'center');

function withHead() {
  const o = WALL();
  const head = placeFixture(fixtureChoice('shower_head'), pt(30, 2), {
    level: F1,
    objects: [...wallsAndOpenings(o), ...looseOn(o, F1)],
    newId: () => SH,
    captureIn: 3.75,
    status: 'new',
  });
  if (head === null) throw new Error('not placed');
  return applyChanges(o, [head]);
}

const ctx = (objects: ReturnType<typeof WALL>, ids: string[]) => ({
  objects,
  level: F1,
  ids,
  newId: idSeq(500),
  highs: NO_NUMBERS,
});

// Every written value must parse as the model reads it.
function changesOf(r: ArrangeResult): Change[] {
  if (!r.ok) throw new Error(`refused ${r.messageKey}`);
  for (const c of r.changes) {
    if (c.value === null) continue;
    const parsed = parseStoredObject({
      id: c.id,
      type: c.value.type,
      schema_version: c.value.schemaVersion,
      data: c.value.data,
    });
    expect(parsed.ok, `${c.id} ${c.value.type} parses`).toBe(true);
  }
  return r.changes;
}
type G = { center: Point; axis: Point; hostWallId: string | null };
const geometryIn = (changes: Change[], id: string): G => {
  const c = changes.filter((x) => x.id === id);
  expect(c).toHaveLength(1);
  return (c[0]!.value!.data as { geometry: G }).geometry;
};

describe('EZD-2044 Mirror and saved groups keep shower heads on a wall (AC-EZD-2044-5)', () => {
  it('AC-EZD-2044-5 Mirror of the head alone leaves it on its wall where it is', () => {
    const changes = changesOf(mirrorChanges(ctx(withHead(), [SH])));
    expect(changes.filter((c) => c.id === SH)).toEqual([]);
  });

  it('AC-EZD-2044-5 Mirror with its wall flips it with the wall, still on the wall face, written once', () => {
    const changes = changesOf(mirrorChanges(ctx(withHead(), [W, SH])));
    expect(geometryIn(changes, SH)).toEqual({ center: pt(90, 5.25), axis: pt(-1, 0), hostWallId: W });
  });

  it('AC-EZD-2044-5 a saved group with its wall places the head on the pasted wall', () => {
    const o = withHead();
    const payload = savedGroupPayload({ objects: o, level: F1, ids: [W, SH] });
    if (payload === null) throw new Error('no payload');
    const changes = changesOf(placeSavedGroup(ctx(o, []), payload, pt(300, 300)));
    const walls = changes.filter((c) => c.value?.type === 'wall' && c.id !== W);
    expect(walls).toHaveLength(1);
    const wall = (walls[0]!.value!.data as { geometry: { start: Point; end: Point } }).geometry;
    const fixtures = changes.filter((c) => c.value?.type === 'fixture');
    expect(fixtures).toHaveLength(1);
    const g = (fixtures[0]!.value!.data as { geometry: G }).geometry;
    expect(g.hostWallId).toBe(walls[0]!.id);
    // 30" along the pasted wall from its start, on its left face (3" off the face, 5.25" off the line).
    expect(g.center.x).toBeCloseTo(Math.min(wall.start.x, wall.end.x) + 30, 9);
    expect(g.center.y).toBeCloseTo(wall.start.y + 5.25, 9);
    expect(g.axis).toEqual(pt(-1, 0));
  });

  it('AC-EZD-2044-5 a saved head alone takes the wall it lands near; in open floor it is placed flagged', () => {
    const o = withHead();
    const payload = savedGroupPayload({ objects: o, level: F1, ids: [SH] });
    if (payload === null) throw new Error('no payload');
    const near = changesOf(placeSavedGroup(ctx(o, []), payload, pt(60, 4)));
    expect((near[0]!.value!.data as { geometry: G }).geometry).toEqual({
      center: pt(60, 5.25),
      axis: pt(-1, 0),
      hostWallId: W,
    });
    const far = changesOf(placeSavedGroup(ctx(o, []), payload, pt(60, 200)));
    expect((far[0]!.value!.data as { geometry: G }).geometry).toEqual({
      center: pt(60, 200),
      axis: pt(-1, 0),
      hostWallId: null,
    });
    expect(far[0]!.value!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});
