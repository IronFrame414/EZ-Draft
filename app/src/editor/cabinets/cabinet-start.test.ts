// EZD-2155 (AC-EZD-2155-1 "dragging a library row ... onto a wall on the canvas creates a cabinet run on that wall
// holding that one box at the drop position ... A drop that lands on no wall adds nothing"; AC-EZD-2155-2 "With a wall
// selected it fills that wall with real boxes in 3" increments plus fillers at walls, around appliances and openings
// already placed (the S04 Auto-fill rules EZD-408 built for an existing run)"; AC-EZD-2155-3 "Each of the two is one
// undo step"). Expected values worked by hand on board S04's 117 1/2" wall, drawn from (0, 0) to (117.5, 0) with its
// 4 1/2" thickness to the right, so its left face is the line y = 0 and its right face the line y = -4.5:
// - B24 let go at (60, 10): left of the wall, so the run is on the left face going +x; the box's middle is at 60, so
//   its left end, the run start, is 60 - 12 = 48.
// - B24 let go at (60, -10): right of the wall; that face is seen from the other side, so the run goes -x from the
//   wall's end (117.5, -4.5); the drop is 57.5 along it, the box's left end 45.5: start x = 117.5 - 45.5 = 72.
// - Auto-fill (EZD-408's worked rows): the empty wall gives F3, B36, B36, B36, F6, total 117, scribe 1/2"; with a 30"
//   door centred at 100 the fill stops at 85: F3, B36, B36, F9, total 84, scribe 1".
// AC-EZD-2155-6 (the gate passes): the gate's test step runs this file with features/cabinets.test.tsx and
// lazy/cabinet-run/CabinetRunView.test.tsx, and its e2e step runs app/e2e/ezd-2155-cabinet-start.spec.ts.
import type { ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { libraryRow } from './cabinet-library';
import {
  cabinetRunCount,
  cabinetStartAutoFillChanges,
  cabinetStartDropChanges,
  cabinetStartSelectedWall,
  cabinetStartSide,
  cabinetStartTapChanges,
  cabinetStartWallAt,
} from './cabinet-start';
import { cabinetView, cabinetViewFit, modelObjects } from './cabinet-view';
import { boardModel, CAB_FLOOR, CAB_RUN, CAB_WALL, cabId } from './test-utils/board-run';

const RUN = 'e0000000-0000-4000-8000-000000000001';
const BOX = 'e0000000-0000-4000-8000-000000000002';
const OTHER_FLOOR = 'e0000000-0000-4000-8000-000000000003';
const ITEM = 'e0000000-0000-4000-8000-000000000004';

// The board's floor and wall with no run and no boxes.
function wallOnly(): Objects {
  const objects = new Map(boardModel());
  objects.delete(CAB_RUN);
  for (let i = 1; i <= 8; i++) objects.delete(cabId(i));
  return objects;
}
const b1 = libraryRow('b1')!;
const drop = (at: { x: number; y: number }, objects = modelObjects(wallOnly())) =>
  cabinetStartDropChanges(objects, {
    wallId: CAB_WALL,
    at,
    row: b1,
    width: 24,
    runId: RUN,
    boxId: BOX,
    name: 'Run 1',
    catalogItemId: ITEM,
  });
const runOf = (objects: Objects) => {
  const run = modelObjects(objects).find((o) => o.type === 'cabinet_run');
  if (run === undefined || run.type !== 'cabinet_run') throw new Error('no run');
  return run;
};
const viewOf = (objects: Objects) => {
  const v = cabinetView(modelObjects(objects), CAB_FLOOR);
  if (v === null) throw new Error('no run');
  return v;
};
const types = (objects: Objects, type: string) => [...objects.values()].filter((v) => v.type === type).length;
let n = 0;
const newId = () => `f0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const room = (boundary: { x: number; y: number }[]): ModelObject =>
  ({
    id: 'e0000000-0000-4000-8000-000000000010',
    type: 'room',
    data: { geometry: { boundary }, status: 'new', level: CAB_FLOOR, attributes: { name: 'Kitchen' } },
  }) as unknown as ModelObject;
const door: ModelObject = {
  id: 'e0000000-0000-4000-8000-000000000011',
  type: 'opening',
  data: {
    geometry: { center: { x: 100, y: 0 }, hostWallId: CAB_WALL, axis: null },
    status: 'existing',
    level: CAB_FLOOR,
    attributes: {
      kind: 'door',
      width: 30,
      height: 80,
      roughOpening: { width: 32, height: 82 },
      sillHeight: 0,
      swing: 'left',
      hand: 'left',
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  },
} as ModelObject;

describe('EZD-2155 the wall a drop or a click lands on', () => {
  const objects = modelObjects(wallOnly());
  it('takes the wall when the point is within reach of its body, on either side and past an end', () => {
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: 60, y: 20 }, 24)).toBe(CAB_WALL);
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: 60, y: -2 }, 0)).toBe(CAB_WALL);
    // The right face is 4 1/2" from the line: 20" off the line is 15 1/2" off the body.
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: 60, y: -20 }, 16)).toBe(CAB_WALL);
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: -10, y: 0 }, 12)).toBe(CAB_WALL);
  });
  it('takes no wall past the reach, or on another floor', () => {
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: 60, y: 30 }, 24)).toBeNull();
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: 60, y: -20 }, 15)).toBeNull();
    expect(cabinetStartWallAt(objects, CAB_FLOOR, { x: -30, y: 0 }, 24)).toBeNull();
    expect(cabinetStartWallAt(objects, OTHER_FLOOR, { x: 60, y: 2 }, 24)).toBeNull();
    expect(cabinetStartWallAt(objects, null, { x: 60, y: 2 }, 24)).toBe(CAB_WALL);
  });
  it('reads the one selected wall; none with no wall, a wall of another floor or something else selected', () => {
    expect(cabinetStartSelectedWall(objects, CAB_FLOOR, [CAB_WALL])).toBe(CAB_WALL);
    expect(cabinetStartSelectedWall(objects, CAB_FLOOR, [CAB_WALL.toUpperCase()])).toBe(CAB_WALL);
    expect(cabinetStartSelectedWall(objects, CAB_FLOOR, [])).toBeNull();
    expect(cabinetStartSelectedWall(objects, CAB_FLOOR, [CAB_FLOOR])).toBeNull();
    expect(cabinetStartSelectedWall(objects, OTHER_FLOOR, [CAB_WALL])).toBeNull();
  });
});

describe('EZD-2155 a library row dropped on a wall with no run', () => {
  it('AC-EZD-2155-1: makes a run on that wall holding that one box, its middle at the drop', () => {
    const store = createModelStore({ objects: wallOnly() });
    expect(cabinetView(modelObjects(store.getState().objects), CAB_FLOOR)).toBeNull();
    store.applyEdit(drop({ x: 60, y: 10 }));
    const now = store.getState().objects;
    const run = runOf(now);
    expect(run.id).toBe(RUN);
    expect(run.data.geometry).toEqual({ hostWallId: CAB_WALL, start: { x: 48, y: 0 }, axis: { x: 1, y: 0 } });
    expect(run.data.level).toBe(CAB_FLOOR);
    expect(run.data.attributes).toEqual({ name: 'Run 1', base: [BOX], upper: [] });
    const box = modelObjects(now).find((o) => o.id === BOX);
    expect(box?.type).toBe('cabinet_box');
    expect(box?.data).toMatchObject({
      status: 'new',
      level: CAB_FLOOR,
      attributes: { code: 'B24', boxType: 'base', width: 24, depth: 24, height: 34.5, catalogItemId: ITEM },
    });
    // The screen then shows the run: one box, on its wall, with the fit chip's numbers.
    const view = viewOf(now);
    expect(view.layout.base.map((s) => [s.code, s.x, s.width])).toEqual([['B24', 0, 24]]);
    expect(view.summary).toMatchObject({ name: 'Run 1', boxCount: 1, fillerCount: 0, total: 24 });
    expect(view.offWall).toBe(false);
    expect(view.layout.wall).toEqual({ from: -48, to: 69.5 });
    expect(cabinetViewFit(view, null)).toMatchObject({ fits: false, total: 24, wallLength: 117.5 });
  });

  it('a drop on the wall\'s other side stands the run on that face, seen from that side', () => {
    const store = createModelStore({ objects: wallOnly() });
    store.applyEdit(drop({ x: 60, y: -10 }));
    const run = runOf(store.getState().objects);
    expect(run.data.geometry.axis.x).toBe(-1);
    expect(run.data.geometry.axis.y).toBeCloseTo(0, 12);
    expect(run.data.geometry.start).toEqual({ x: 72, y: -4.5 });
    const view = viewOf(store.getState().objects);
    expect(view.offWall).toBe(false);
    expect(view.layout.face?.side).toBe('right');
    expect(view.layout.wall?.from).toBeCloseTo(-45.5, 9);
    expect(view.layout.wall?.to).toBeCloseTo(72, 9);
  });

  it('the box stays within the wall\'s length and is placed to 1/16"', () => {
    const startX = (at: { x: number; y: number }) => {
      const store = createModelStore({ objects: wallOnly() });
      store.applyEdit(drop(at));
      return runOf(store.getState().objects).data.geometry.start.x;
    };
    expect(startX({ x: 5, y: 3 })).toBe(0);
    // 117 1/2 - 24 = 93 1/2.
    expect(startX({ x: 115, y: 3 })).toBe(93.5);
    expect(startX({ x: 60.03, y: 3 })).toBe(48);
  });

  it('AC-EZD-2155-3: one undo removes the run and its box; redo puts them back', () => {
    const store = createModelStore({ objects: wallOnly() });
    store.applyEdit(drop({ x: 60, y: 10 }));
    expect([types(store.getState().objects, 'cabinet_run'), types(store.getState().objects, 'cabinet_box')]).toEqual([1, 1]);
    store.undo();
    expect([types(store.getState().objects, 'cabinet_run'), types(store.getState().objects, 'cabinet_box')]).toEqual([0, 0]);
    expect(types(store.getState().objects, 'wall')).toBe(1);
    store.redo();
    expect(runOf(store.getState().objects).data.attributes.base).toEqual([BOX]);
    expect(types(store.getState().objects, 'cabinet_box')).toBe(1);
  });

  it('a wall that is not in the model adds nothing', () => {
    expect(
      cabinetStartDropChanges(modelObjects(wallOnly()), {
        wallId: OTHER_FLOOR,
        at: { x: 60, y: 10 },
        row: b1,
        width: 24,
        runId: RUN,
        boxId: BOX,
        name: 'Run 1',
        catalogItemId: null,
      }),
    ).toEqual([]);
  });
});

describe('EZD-2155 Auto-fill on a wall with no run', () => {
  const fill = (objects: readonly ModelObject[]) =>
    cabinetStartAutoFillChanges(objects, { wallId: CAB_WALL, increment: 3, runId: RUN, name: 'Run 1', newId });

  it('AC-EZD-2155-2: fills the 117 1/2" wall with B36 boxes and fillers in 3" steps, as Auto-fill of a run does', () => {
    const store = createModelStore({ objects: wallOnly() });
    const r = fill(modelObjects(store.getState().objects));
    expect(r.fill).not.toBeNull();
    // Nothing is in the model until the changes are applied (Confirm).
    expect(types(store.getState().objects, 'cabinet_run')).toBe(0);
    store.applyEdit(r.changes);
    const view = viewOf(store.getState().objects);
    expect(view.run.id).toBe(RUN);
    expect(view.run.data.geometry).toEqual({ hostWallId: CAB_WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } });
    expect(view.layout.base.map((s) => s.code)).toEqual(['F3', 'B36', 'B36', 'B36', 'F6']);
    for (const s of view.layout.base.filter((x) => x.kind === 'box')) expect(s.width % 3).toBe(0);
    expect(view.summary).toMatchObject({ name: 'Run 1', total: 117, boxCount: 3, fillerCount: 2, scribe: 0.5 });
    expect(cabinetViewFit(view, null)).toMatchObject({ fits: true, wallLength: 117.5, gap: 0.5 });
  });

  it('AC-EZD-2155-3: one undo removes the run and every box in it; redo puts them back', () => {
    const store = createModelStore({ objects: wallOnly() });
    store.applyEdit(fill(modelObjects(store.getState().objects)).changes);
    const count = () =>
      ['cabinet_run', 'cabinet_box', 'cabinet_filler'].map((t) => types(store.getState().objects, t));
    expect(count()).toEqual([1, 3, 2]);
    store.undo();
    expect(count()).toEqual([0, 0, 0]);
    store.redo();
    expect(count()).toEqual([1, 3, 2]);
  });

  it('fills around an opening already placed: a 30" door centred at 100 stops the fill at 85', () => {
    const store = createModelStore({ objects: wallOnly() });
    const r = fill([...modelObjects(store.getState().objects), door]);
    store.applyEdit(r.changes);
    const view = viewOf(store.getState().objects);
    expect(view.layout.base.map((s) => s.code)).toEqual(['F3', 'B36', 'B36', 'F9']);
    expect(view.summary).toMatchObject({ total: 84, scribe: 1 });
  });

  it('stands the run on the face a room lies on; with none, on the face on the wall\'s line', () => {
    const objects = modelObjects(wallOnly());
    const wall = objects.find((o) => o.type === 'wall');
    if (wall === undefined || wall.type !== 'wall') throw new Error('no wall');
    expect(cabinetStartSide(objects, wall)).toBe('left');
    const below = room([
      { x: 0, y: -4.5 },
      { x: 117.5, y: -4.5 },
      { x: 117.5, y: -100 },
      { x: 0, y: -100 },
    ]);
    expect(cabinetStartSide([...objects, below], wall)).toBe('right');
    const r = fill([...objects, below]);
    const run = r.changes.find((c) => c.id === RUN)?.value?.data as { geometry: { start: unknown; axis: { x: number } } };
    expect(run.geometry.start).toEqual({ x: 117.5, y: -4.5 });
    expect(run.geometry.axis.x).toBe(-1);
    const above = room([
      { x: 0, y: 0 },
      { x: 117.5, y: 0 },
      { x: 117.5, y: 100 },
      { x: 0, y: 100 },
    ]);
    expect(cabinetStartSide([...objects, above], wall)).toBe('left');
  });

  it('a wall that is not in the model fills nothing', () => {
    const r = cabinetStartAutoFillChanges(modelObjects(wallOnly()), {
      wallId: OTHER_FLOOR,
      increment: 3,
      runId: RUN,
      name: 'Run 1',
      newId,
    });
    expect(r).toEqual({ changes: [], fill: null });
  });

  it('counts the runs in the model for the next run\'s name', () => {
    expect(cabinetRunCount(modelObjects(wallOnly()))).toBe(0);
    expect(cabinetRunCount(modelObjects(boardModel()))).toBe(1);
  });
});

// EZD-2173 (audit 2026-12-17 N5; AC-EZD-2173-1 "With a wall selected and no cabinet run, a tap or Enter on a library
// row starts a run on that wall with that cabinet, as a drag onto the wall does"). By hand on the same 117 1/2" wall:
// no pointer says where, so the run stands on the room face (the face Auto-fill fills) from its left end: with no room,
// the left face y = 0 going +x from (0, 0); with a room below, the right face going -x from the wall's end (117.5, -4.5).
// B24 is the run's one box, 0 to 24 along it.
describe('EZD-2173 a library row tapped with a wall selected and no run', () => {
  const tap = (objects: readonly ModelObject[], wallId = CAB_WALL) =>
    cabinetStartTapChanges(objects, {
      wallId,
      row: b1,
      width: 24,
      runId: RUN,
      boxId: BOX,
      name: 'Run 1',
      catalogItemId: ITEM,
    });
  it('AC-EZD-2173-1: starts a run on that wall holding that one box at the run\'s start', () => {
    const store = createModelStore({ objects: wallOnly() });
    store.applyEdit(tap(modelObjects(wallOnly())));
    const now = store.getState().objects;
    const run = runOf(now);
    expect(run.data.geometry).toEqual({ hostWallId: CAB_WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } });
    expect(run.data.attributes).toEqual({ name: 'Run 1', base: [BOX], upper: [] });
    expect(modelObjects(now).find((o) => o.id === BOX)?.data).toMatchObject({
      level: CAB_FLOOR,
      attributes: { code: 'B24', boxType: 'base', width: 24, catalogItemId: ITEM },
    });
    const view = viewOf(now);
    expect(view.layout.base.map((s) => [s.code, s.x, s.width])).toEqual([['B24', 0, 24]]);
    expect(view.offWall).toBe(false);
    expect(view.layout.wall).toEqual({ from: 0, to: 117.5 });
  });
  it('stands the run on the face a room lies on', () => {
    const objects = [
      ...modelObjects(wallOnly()),
      room([
        { x: 0, y: -4.5 },
        { x: 117.5, y: -4.5 },
        { x: 117.5, y: -100 },
        { x: 0, y: -100 },
      ]),
    ];
    const run = tap(objects).find((c) => c.id === RUN)?.value?.data as {
      geometry: { start: unknown; axis: { x: number } };
    };
    expect(run.geometry.start).toEqual({ x: 117.5, y: -4.5 });
    expect(run.geometry.axis.x).toBe(-1);
  });
  it('is one undo step; a wall that is not in the model adds nothing', () => {
    const store = createModelStore({ objects: wallOnly() });
    store.applyEdit(tap(modelObjects(wallOnly())));
    store.undo();
    expect([types(store.getState().objects, 'cabinet_run'), types(store.getState().objects, 'cabinet_box')]).toEqual([0, 0]);
    expect(tap(modelObjects(wallOnly()), OTHER_FLOOR)).toEqual([]);
  });
});
