// EZD-2112 (AC-EZD-2112-1 "each accepted cabinet is a box in a cabinet run on its wall with the width, height and type
// its label gives (W3030 is a 30" wide, 30" tall wall cabinet; B24 a 24" base cabinet), and the status Existing or New
// it was reviewed as"; AC-EZD-2112-2 "A rejected cabinet writes nothing"; AC-EZD-2112-3 "The imported run shows its
// run total against the wall length as a drawn run does, and the cabinet schedule lists the imported codes").
// Expected numbers: sizes from the labels (vault/build/assumptions/EZD-915.md Settled: B, DB, SB boxes 24" deep x
// 34 1/2" high; W then width and height, 12" deep); faces from EZD-408's library rule (one door with a drawer to 24",
// two doors with a drawer above; wall boxes doors only); status Existing (06 W2 step 5, S02 Data shown "status
// (existing)"). The wall runs (0,0) to (60,0) with the import's default thickness side right (walls/wall.ts
// createWallData), so its left face is its own line (y 0) and its right face is 4.5" below (y -4.5).
import { isCabinetRunOffWall, parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { cabinetView, cabinetViewFit } from '../../editor/cabinets/cabinet-view';
import { cabinetSchedule } from '../../lib/cabinets/cabinet-schedule';
import type { ReviewCabinet, ReviewItem } from '../../lib/imports/review';
import { finishItems } from '../../lib/imports/review-fix';
import { importedCabinetFace } from './finish-cabinets';
import { importObjects } from './finish-import';

const LEVEL = '00000000-0000-4000-8000-0000000000aa';
const wall: ReviewItem = {
  id: 'wall-1',
  type: 'wall',
  number: 1,
  side: 'north',
  confidence: 95,
  geometry: { start: { x: 0, y: 0 }, end: { x: 60, y: 0 } },
  thickness: 4.5,
};

function cabinet(id: string, code: string, at: { x: number; y: number }, run = 1): ReviewCabinet {
  const upper = code.startsWith('W');
  const width = upper ? Number(code.slice(1, 3)) : Number(code.replace(/^[A-Z]+/, ''));
  return {
    id,
    type: 'cabinet',
    number: Number(id.replace(/\D/g, '')),
    confidence: 95,
    code,
    boxType: upper
      ? 'wall'
      : code.startsWith('SB')
        ? 'sink_base'
        : code.startsWith('DB')
          ? 'drawer_base'
          : 'base',
    width,
    depth: upper ? 12 : 24,
    height: upper ? Number(code.slice(3, 5)) : 34.5,
    center: at,
    outline: null,
    run,
    check: { plan: 'agrees', elevation: 'agrees', planSize: null, elevationSize: null },
  };
}

function ctx() {
  let n = 0;
  return {
    level: LEVEL,
    appUserId: '00000000-0000-4000-8000-0000000000bb',
    now: '2026-12-15T12:00:00.000Z',
    firstRoomNumber: 1,
    tolerance: 0.5,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
}

function finish(
  items: ReviewItem[],
  decisions: Record<string, 'accepted' | 'rejected'>,
  extra = {},
): ModelObject[] {
  const r = importObjects(finishItems(items, decisions, {}), {}, { ...ctx(), ...extra });
  expect(r).not.toBeNull();
  return r!.objects.map((s) => {
    const p = parseStoredObject(s);
    if (!p.ok) throw new Error('invalid object');
    return p.object;
  });
}

const runs = (objects: ModelObject[]) =>
  objects.flatMap((o) => (o.type === 'cabinet_run' ? [o] : []));
const box = (objects: ModelObject[], id: string) => {
  const o = objects.find((x) => x.id === id);
  if (o?.type !== 'cabinet_box') throw new Error(`no box ${id}`);
  return o;
};

describe('EZD-2112 Finish import writes accepted supplier cabinets', () => {
  it('AC-EZD-2112-1: B30 and W3030 against the wall face are one run on that wall, Existing, sized from labels', () => {
    // Both boxes 0 to 30 along the wall on its left face: B30 24" deep (centre 12 off the face), W3030 12" deep.
    const items = [
      wall,
      cabinet('c1', 'B30', { x: 15, y: 12 }),
      cabinet('c2', 'W3030', { x: 15, y: 6 }),
    ];
    const objects = finish(items, { 'wall-1': 'accepted', c1: 'accepted', c2: 'accepted' });
    const w = objects.find((o) => o.type === 'wall')!;
    const [run, ...more] = runs(objects);
    expect(more).toEqual([]);
    expect(run!.data.geometry).toEqual({
      hostWallId: w.id,
      start: { x: 0, y: 0 },
      axis: { x: 1, y: 0 },
    });
    expect(run!.data.level).toBe(LEVEL);
    expect(run!.data.attributes.name).toBe('Run 1');
    expect(run!.data.attributes.base).toHaveLength(1);
    expect(run!.data.attributes.upper).toHaveLength(1);
    expect(box(objects, run!.data.attributes.base[0]!).data).toEqual({
      status: 'existing',
      level: LEVEL,
      attributes: {
        code: 'B30',
        boxType: 'base',
        width: 30,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_doors_2',
        hingeSide: 'pair',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    });
    expect(box(objects, run!.data.attributes.upper[0]!).data).toEqual({
      status: 'existing',
      level: LEVEL,
      attributes: {
        code: 'W3030',
        boxType: 'wall',
        width: 30,
        depth: 12,
        height: 30,
        faceLayout: 'doors_2',
        hingeSide: 'pair',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    });
    expect(isCabinetRunOffWall(run!, objects)).toBe(false);
  });

  it('AC-EZD-2112-1: B24 beside W3030 (the fixture layout) is one run, W3030 in the upper row', () => {
    // B24 0 to 24, W3030 24 to 54, one review run (EZD-915 Settled "Boxes in one row of labels along a wall become one
    // run ... Upper (W) codes go in the upper row"; fixture expected.json "runs": 1). The run starts at 0.
    const items = [
      wall,
      cabinet('c1', 'B24', { x: 12, y: 12 }),
      cabinet('c2', 'W3030', { x: 39, y: 6 }),
    ];
    const objects = finish(items, { 'wall-1': 'accepted', c1: 'accepted', c2: 'accepted' });
    const [run, ...more] = runs(objects);
    expect(more).toEqual([]);
    expect(run!.data.geometry.start).toEqual({ x: 0, y: 0 });
    expect(run!.data.attributes.name).toBe('Run 1');
    expect(run!.data.attributes.base).toHaveLength(1);
    expect(run!.data.attributes.upper).toHaveLength(1);
    expect(box(objects, run!.data.attributes.base[0]!).data.attributes).toMatchObject({
      code: 'B24',
      boxType: 'base',
      width: 24,
      height: 34.5,
      faceLayout: 'drawer_door_1',
      hingeSide: 'left',
    });
    expect(box(objects, run!.data.attributes.upper[0]!).data.attributes).toMatchObject({
      code: 'W3030',
      boxType: 'wall',
      width: 30,
      height: 30,
    });
    expect(isCabinetRunOffWall(run!, objects)).toBe(false);
  });

  it('two review runs on one wall face are two runs', () => {
    const items = [
      wall,
      cabinet('c1', 'B24', { x: 12, y: 12 }, 1),
      cabinet('c2', 'B18', { x: 51, y: 12 }, 2),
    ];
    const objects = finish(items, { 'wall-1': 'accepted', c1: 'accepted', c2: 'accepted' });
    const r = runs(objects);
    expect(r.map((x) => [x.data.attributes.name, x.data.geometry.start])).toEqual([
      ['Run 1', { x: 0, y: 0 }],
      ['Run 2', { x: 42, y: 0 }],
    ]);
  });

  it('a box against the right face runs the other way, from the wall end', () => {
    // B24 0 to 24 along the wall, back on the right face (y -4.5): the run starts at the wall's end side, so the box's
    // left end along the reversed axis is 60 - 24 = 36 from (60, -4.5), at (24, -4.5).
    const objects = finish([wall, cabinet('c1', 'B24', { x: 12, y: -16.5 })], {
      'wall-1': 'accepted',
      c1: 'accepted',
    });
    const [run] = runs(objects);
    expect(run!.data.geometry.start).toEqual({ x: 24, y: -4.5 });
    expect(run!.data.geometry.axis).toEqual({ x: -1, y: 0 });
    expect(isCabinetRunOffWall(run!, objects)).toBe(false);
  });

  it('boxes in one row are ordered along the run; a box on a wall already in the model is hosted on it', () => {
    const existing = finish([wall], { 'wall-1': 'accepted' }).filter((o) => o.type === 'wall');
    const objects = finish(
      [cabinet('c1', 'SB30', { x: 39, y: 12 }), cabinet('c2', 'DB24', { x: 12, y: 12 })],
      { c1: 'accepted', c2: 'accepted' },
      { existingWalls: existing, firstRunNumber: 3 },
    );
    const [run] = runs(objects);
    expect(run!.data.geometry.hostWallId).toBe(existing[0]!.id);
    expect(run!.data.attributes.name).toBe('Run 3');
    expect(run!.data.attributes.base.map((id) => box(objects, id).data.attributes.code)).toEqual([
      'DB24',
      'SB30',
    ]);
    expect(box(objects, run!.data.attributes.base[0]!).data.attributes.faceLayout).toBe(
      'drawers_3',
    );
    expect(box(objects, run!.data.attributes.base[1]!).data.attributes.faceLayout).toBe(
      'false_drawer_doors_2',
    );
    expect(isCabinetRunOffWall(run!, [...existing, ...objects])).toBe(false);
  });

  it('a box on no wall is in a run with no host', () => {
    const objects = finish([wall, cabinet('c1', 'B24', { x: 12, y: 60 })], {
      'wall-1': 'accepted',
      c1: 'accepted',
    });
    const [run] = runs(objects);
    expect(run!.data.geometry.hostWallId).toBeNull();
    expect(run!.data.geometry.start).toEqual({ x: 0, y: 48 });
  });

  it('AC-EZD-2112-2: a rejected cabinet writes nothing', () => {
    const items = [
      wall,
      cabinet('c1', 'B24', { x: 12, y: 12 }),
      cabinet('c2', 'W3030', { x: 39, y: 6 }),
    ];
    const objects = finish(items, { 'wall-1': 'accepted', c1: 'accepted', c2: 'rejected' });
    expect(objects.map((o) => o.type).sort()).toEqual(['cabinet_box', 'cabinet_run', 'wall']);
    expect(
      objects.some((o) => o.type === 'cabinet_box' && o.data.attributes.code === 'W3030'),
    ).toBe(false);
    const none = finish(items, { 'wall-1': 'accepted', c1: 'rejected', c2: 'rejected' });
    expect(none.map((o) => o.type)).toEqual(['wall']);
  });

  it('AC-EZD-2112-3: the run total reads against the 60" wall and the schedule lists the codes', () => {
    const items = [
      wall,
      cabinet('c1', 'B24', { x: 12, y: 12 }),
      cabinet('c2', 'B30', { x: 39, y: 12 }),
      cabinet('c3', 'W3030', { x: 39, y: 6 }),
    ];
    const objects = finish(items, {
      'wall-1': 'accepted',
      c1: 'accepted',
      c2: 'accepted',
      c3: 'accepted',
    });
    const view = cabinetView(objects, LEVEL, runs(objects)[0]!.id);
    // Base row 24 + 30 = 54 against the 60" wall: 6 short, no fillers, fit tolerance not set (EZD-407).
    expect(cabinetViewFit(view!, null)).toMatchObject({
      total: 54,
      wallLength: 60,
      gap: 6,
      fits: false,
    });
    expect(cabinetSchedule(objects).map((r) => [r.code, r.qty, r.existing])).toEqual([
      ['B24', 1, 1],
      ['B30', 1, 1],
      ['W3030', 1, 1],
    ]);
  });

  it('faces follow EZD-408: a 24" base has one door and a drawer, a 30" wall box two doors', () => {
    expect(importedCabinetFace('base', 24)).toEqual({
      faceLayout: 'drawer_door_1',
      hingeSide: 'left',
    });
    expect(importedCabinetFace('wall', 30)).toEqual({ faceLayout: 'doors_2', hingeSide: 'pair' });
    expect(importedCabinetFace('wall', 15)).toEqual({ faceLayout: 'door_1', hingeSide: 'left' });
    expect(importedCabinetFace('sink_base', 24)).toEqual({
      faceLayout: 'false_drawer_door_1',
      hingeSide: 'left',
    });
  });
});
