// EZD-3059 (2.5D build spec "Model data > Island or peninsula run": attachedWallId, peninsulas only; ticket spec_ref:
// an island run placed or dragged with an end within 8" of a wall's inside face snaps flush, square to the wall, and
// stores attachedWallId; more than 8" away clears it; AC-EZD-3059-1 to -4). Expected values worked by hand:
// roomWalls(144, 120) has W4 from (0, 120) to (0, 0) with its thickness outside, so its inside face is x = 0, facing +x;
// W2's inside face is x = 144, facing -x. The run starts at (30, 48) along +x with two 24" x 24" boxes (offsets 0 and
// 24, centres (42, 60) and (66, 60)), so it is 48" long and its start end face is the segment x = 30, y 48 to 72.
// Moved by (-24, 0) that end is 6" from W4's face: it snaps to x = 0, the run stays along +x (square to W4), its start
// is (0, 48) and the boxes' centres are (12, 60) and (36, 60). Moved by (-21, 0) the end is 9" away: no snap, start
// (9, 48). A peninsula at (0, 48) moved by (20, 0) is 20" away: an island again at (20, 48).
// Turned run: one 24" box, axis (0.8, 0.6) (36.8699 degrees), start (118, 40). Its far end's back corner is
// (118, 40) + 24 (0.8, 0.6) = (137.2, 54.4), 6.8" from W2's face; the front corner (137.2, 54.4) + 24 (-0.6, 0.8) =
// (122.8, 73.6) is farther. The end's middle (130, 64) goes to (144, 64) on the face, the run turns to axis (1, 0)
// (into the room is -x, so the far end points +x), its far back corner is (144, 52) and its start (120, 52). The box's
// centre, 12" along and 12" out in the run's frame, goes from (120.4, 56.8) to (132, 64) and its rotation from
// 36.8699 to 0.
import { describe, expect, it } from 'vitest';
import { moveSelection } from '../moves/selection';
import type { ModelObject, Point } from '../schema';
import { ID, LEVEL_1, roomWalls } from '../walls/test-utils/fixtures';
import { hostedCabinetHeights } from './heights';
import { dragIslandRun, peninsulaWallAt, settleIslandRun, PENINSULA_SNAP_IN } from './peninsula';
import type { CabinetRun, CabinetRunMember } from './run';

const P = (x: number, y: number): Point => ({ x, y });
const RUN = '00000000-0000-4000-8000-000000003591';
const A = '00000000-0000-4000-8000-000000003592';
const B = '00000000-0000-4000-8000-000000003593';
const TURN_DEG = (Math.atan2(0.6, 0.8) * 180) / Math.PI;

const box = (id: string, offset: number, position: Point, rotation = 0): CabinetRunMember =>
  ({
    id,
    type: 'cabinet_box',
    data: {
      geometry: { host: { kind: 'run', runId: RUN }, offset, position, rotation },
      status: 'new',
      level: LEVEL_1,
      attributes: {
        code: 'B24',
        boxType: 'base',
        width: 24,
        depth: 24,
        height: 34.5,
        faceLayout: 'door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
        group: 'base',
        counter: true,
      },
    },
  }) as CabinetRunMember;

const run = (
  start: Point,
  axis: Point,
  base: string[],
  extra: Record<string, unknown> = { kind: 'island' },
): CabinetRun =>
  ({
    id: RUN,
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: null, start, axis },
      level: LEVEL_1,
      attributes: { name: 'Island', base, upper: [], baseHeight: 36, ...extra },
    },
  }) as CabinetRun;

const islandModel = (start = P(30, 48)): ModelObject[] => [
  ...roomWalls(144, 120),
  run(start, P(1, 0), [A, B]),
  box(A, 0, P(start.x + 12, start.y + 12)),
  box(B, 24, P(start.x + 36, start.y + 12)),
];

const peninsulaModel = (): ModelObject[] => [
  ...roomWalls(144, 120),
  run(P(0, 48), P(1, 0), [A, B], { kind: 'peninsula', attachedWallId: ID.W4 }),
  box(A, 0, P(12, 60)),
  box(B, 24, P(36, 60)),
];

const byId = (list: readonly ModelObject[], id: string) => list.find((o) => o.id === id)!;
const runOf = (list: readonly ModelObject[]) => byId(list, RUN) as CabinetRun;
const posOf = (list: readonly ModelObject[], id: string) =>
  (byId(list, id) as CabinetRunMember).data.geometry!;
const near = (got: Point, want: Point) => {
  expect(got.x).toBeCloseTo(want.x, 9);
  expect(got.y).toBeCloseTo(want.y, 9);
};

describe('EZD-3059 peninsula runs attached to a wall', () => {
  it('the snap reach is the spec placement snap, 8"', () => {
    expect(PENINSULA_SNAP_IN).toBe(8);
  });

  it('AC-EZD-3059-1 an island run dragged so its end is 6" from the west wall snaps flush, square, attached', () => {
    const out = dragIslandRun(runOf(islandModel()), islandModel(), P(-24, 0));
    const r = runOf(out);
    near(r.data.geometry.start, P(0, 48));
    expect(r.data.geometry.axis).toEqual({ x: 1, y: 0 });
    expect(r.data.attributes.kind).toBe('peninsula');
    expect(r.data.attributes.attachedWallId).toBe(ID.W4);
    near(posOf(out, A).position!, P(12, 60));
    near(posOf(out, B).position!, P(36, 60));
    expect(posOf(out, A).rotation).toBe(0);
  });

  it('AC-EZD-3059-2 the same run dragged so its end is 9" from the face stays an island where it was dropped', () => {
    const out = dragIslandRun(runOf(islandModel()), islandModel(), P(-21, 0));
    const r = runOf(out);
    near(r.data.geometry.start, P(9, 48));
    expect(r.data.attributes.kind).toBe('island');
    expect(r.data.attributes.attachedWallId).toBeUndefined();
    near(posOf(out, A).position!, P(21, 60));
    near(posOf(out, B).position!, P(45, 60));
  });

  it('AC-EZD-3059-3 a peninsula dragged 20" from its wall is an island with no attached wall', () => {
    const out = dragIslandRun(runOf(peninsulaModel()), peninsulaModel(), P(20, 0));
    const r = runOf(out);
    near(r.data.geometry.start, P(20, 48));
    expect(r.data.attributes.kind).toBe('island');
    expect('attachedWallId' in r.data.attributes).toBe(false);
    near(posOf(out, A).position!, P(32, 60));
  });

  it('a peninsula slid along its wall stays attached and flush', () => {
    const out = dragIslandRun(runOf(peninsulaModel()), peninsulaModel(), P(3, 10));
    const r = runOf(out);
    near(r.data.geometry.start, P(0, 58));
    expect(r.data.attributes.attachedWallId).toBe(ID.W4);
    near(posOf(out, A).position!, P(12, 70));
  });

  it('a turned run within 8" of the east wall turns square to it about its end and its box turns with it', () => {
    const start = P(118, 40);
    const objects: ModelObject[] = [
      ...roomWalls(144, 120),
      run(start, P(0.8, 0.6), [A]),
      box(A, 0, P(120.4, 56.8), TURN_DEG),
    ];
    const hit = peninsulaWallAt(runOf(objects), objects);
    expect(hit?.wall.id).toBe(ID.W2);
    expect(hit?.end).toBe('end');
    expect(hit?.distance).toBeCloseTo(6.8, 9);
    const out = settleIslandRun(runOf(objects), objects);
    const r = runOf(out);
    near(r.data.geometry.start, P(120, 52));
    near(r.data.geometry.axis, P(1, 0));
    expect(r.data.attributes.attachedWallId).toBe(ID.W2);
    near(posOf(out, A).position!, P(132, 64));
    expect(posOf(out, A).rotation).toBeCloseTo(0, 9);
  });

  it('a run lying along a wall 4" off it does not swing onto it', () => {
    const objects: ModelObject[] = [
      ...roomWalls(144, 120),
      run(P(40, 4), P(1, 0), [A]),
      box(A, 0, P(52, 16)),
    ];
    expect(peninsulaWallAt(runOf(objects), objects)).toBeNull();
    expect(settleIslandRun(runOf(objects), objects)).toEqual([]);
  });

  it('a run on a wall is not settled', () => {
    const objects: ModelObject[] = [...roomWalls(144, 120)];
    const onWall = {
      ...run(P(4, 0), P(1, 0), [A], {}),
      data: {
        ...run(P(4, 0), P(1, 0), [A], {}).data,
        geometry: { hostWallId: ID.W1, start: P(4, 0), axis: P(1, 0) },
      },
    } as CabinetRun;
    expect(settleIslandRun(onWall, objects)).toEqual([]);
    expect(dragIslandRun(onWall, objects, P(-24, 0))).toEqual([]);
  });

  it('AC-EZD-3059-1 moveSelection of the run id moves the run and its boxes once, even with a box selected too', () => {
    const r = moveSelection(islandModel(), [RUN, A], P(-24, 0));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed.filter((o) => o.id === A)).toHaveLength(1);
    expect(runOf(r.changed).data.attributes.attachedWallId).toBe(ID.W4);
    near(posOf(r.changed, A).position!, P(12, 60));
  });

  it("AC-EZD-3059-4 a peninsula's base cabinets read the run's base height, as an island's do (rule 2)", () => {
    const pen = peninsulaModel();
    expect(hostedCabinetHeights(byId(pen, A) as CabinetRunMember, 'base', pen)).toEqual({
      bottom: 0,
      top: 36,
    });
    const isl = islandModel();
    expect(hostedCabinetHeights(byId(isl, A) as CabinetRunMember, 'base', isl)).toEqual({
      bottom: 0,
      top: 36,
    });
  });
});
