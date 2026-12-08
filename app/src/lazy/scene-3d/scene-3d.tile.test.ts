// EZD-1614 (AC-EZD-1614-2 "The same holds in 3D": changing the start point moves the cuts, and wall tile is cut around
// openings; vault/build/assumptions/EZD-1614.md Settled "3D drawing and limits", "Test numbers"). Hand figures: wall A
// runs (0,0) to (120,0) with its thickness to the right, so its left face is the line y = 0 and out from it is +y. Its
// left face is tiled in 12" squares from the floor to 96": joints at x 12, 24 ... 108"; from a start 3" along, at 3,
// 15 ... 111". A 36" x 48" window centred 60" along on a 36" sill takes x 42-78", z 36-84". The room floor is 120" x
// 96" at floor level 0.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import { TILE_LINE_LIFT_IN } from '@ezdraft/geometry/scene3d';
import { LineSegments, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const A = '20000000-0000-4000-8000-00000000000a';
const WIN = '30000000-0000-4000-8000-000000000001';
const ROOM = '40000000-0000-4000-8000-000000000001';
const WT = '50000000-0000-4000-8000-000000000001';
const FT = '50000000-0000-4000-8000-000000000002';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wallValue(start: Point, end: Point) {
  const made = createWallData({ start, end, level: FLOOR, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  return v('wall', made.data);
}

const windowValue = () =>
  v('opening', {
    geometry: { center: { x: 60, y: 0 }, hostWallId: A, axis: null },
    status: 'new',
    level: FLOOR,
    attributes: {
      kind: 'window',
      width: 36,
      height: 48,
      roughOpening: { width: 38, height: 50 },
      sillHeight: 36,
      swing: null,
      hand: null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  });

const wallTile = (start: Point, size = 12) =>
  v('tile_layout', {
    geometry: { host: { kind: 'wall', wallId: A, side: 'left', height: 96 }, start },
    status: 'new',
    level: FLOOR,
    attributes: { pattern: 'straight', tileWidth: size, tileHeight: size, joint: 0 },
  });

const floorTile = (start: Point) =>
  v('tile_layout', {
    geometry: { host: { kind: 'floor', roomId: ROOM }, start },
    status: 'new',
    level: FLOOR,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 12, joint: 0 },
  });

const roomValue = () =>
  v('room', {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 0, y: 96 },
        { x: 120, y: 96 },
        { x: 120, y: 0 },
      ],
    },
    status: 'new',
    level: FLOOR,
    attributes: newRoomAttributes('Bath'),
    closureOverride: null,
  });

function model(extra: [string, ObjectValue][] = []) {
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    [A, wallValue({ x: 0, y: 0 }, { x: 120, y: 0 })],
    [ROOM, roomValue()],
    ...extra,
  ]);
}

const tileLines = (mesh: Object3D | undefined, layout: string) =>
  (mesh?.children ?? []).filter(
    (c): c is LineSegments => c instanceof LineSegments && c.userData.tileLayout === layout,
  );

type Seg = { a: number[]; b: number[] };
const segsOf = (lines: LineSegments[]): Seg[] =>
  lines.flatMap((l) => {
    const p = l.geometry.getAttribute('position');
    const out: Seg[] = [];
    for (let i = 0; i + 1 < p.count; i += 2)
      out.push({
        a: [p.getX(i), p.getY(i), p.getZ(i)],
        b: [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)],
      });
    return out;
  });
const round = (x: number) => Math.round(x * 1e4) / 1e4;
const uprightXs = (segs: Seg[]) =>
  [...new Set(segs.filter((s) => round(s.a[0]!) === round(s.b[0]!)).map((s) => round(s.a[0]!)))]
    .filter((x) => x > 0 && x < 120)
    .sort((p, q) => p - q);

describe('EZD-1614 tile in the 3D scene', () => {
  it('AC-EZD-1614-2: wall tile lines lie on the face, and moving the start 3" moves every joint 3"', () => {
    const store = createModelStore({ objects: model([[WT, wallTile({ x: 0, y: 0 })]]) });
    const scene = createScene3d({ store });
    const before = segsOf(tileLines(scene.meshOf(A), WT));
    expect(uprightXs(before)).toEqual([12, 24, 36, 48, 60, 72, 84, 96, 108]);
    // On the left face (y = 0), the lift out from it.
    expect(new Set(before.flatMap((s) => [round(s.a[1]!), round(s.b[1]!)]))).toEqual(
      new Set([round(TILE_LINE_LIFT_IN)]),
    );
    const t = store.getState().objects.get(WT)!;
    const g = t.data.geometry as { host: unknown; start: Point };
    store.applyEdit([
      { id: WT, value: { ...t, data: { ...t.data, geometry: { ...g, start: { x: 3, y: 0 } } } } },
    ] as never);
    const after = segsOf(tileLines(scene.meshOf(A), WT));
    expect(uprightXs(after)).toEqual([3, 15, 27, 39, 51, 63, 75, 87, 99, 111]);
    // The 3" and 9" end columns are cut pieces, drawn as cut lines.
    const cut = tileLines(scene.meshOf(A), WT).find((l) => l.name === `${WT}:tile-cut`)!;
    expect(uprightXs(segsOf([cut]))).toEqual(expect.arrayContaining([3, 111]));
    scene.dispose();
  });

  it('wall tile is cut around a window in 3D', () => {
    const store = createModelStore({
      objects: model([
        [WIN, windowValue()],
        [WT, wallTile({ x: 0, y: 0 })],
      ]),
    });
    const scene = createScene3d({ store });
    const segs = segsOf(tileLines(scene.meshOf(A), WT));
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) {
      const mx = (s.a[0]! + s.b[0]!) / 2;
      const mz = (s.a[2]! + s.b[2]!) / 2;
      expect(mx > 42 + 1e-6 && mx < 78 - 1e-6 && mz > 36 + 1e-6 && mz < 84 - 1e-6).toBe(false);
    }
    // The window's sides are cut lines from 36" to 84".
    const cut = segsOf(tileLines(scene.meshOf(A), WT).filter((l) => l.name === `${WT}:tile-cut`));
    for (const x of [42, 78]) {
      const up = cut.filter((s) => round(s.a[0]!) === x && round(s.b[0]!) === x);
      expect(round(up.reduce((h, s) => h + Math.abs(s.b[2]! - s.a[2]!), 0))).toBe(48);
    }
    scene.dispose();
  });

  it('floor tile lies on the room floor and moves with its start point', () => {
    const store = createModelStore({ objects: model([[FT, floorTile({ x: 0, y: 0 })]]) });
    const scene = createScene3d({ store });
    const segs = segsOf(tileLines(scene.meshOf(ROOM), FT));
    expect(new Set(segs.map((s) => round(s.a[2]!)))).toEqual(new Set([round(TILE_LINE_LIFT_IN)]));
    expect(uprightXs(segs)).toEqual([12, 24, 36, 48, 60, 72, 84, 96, 108]);
    const t = store.getState().objects.get(FT)!;
    const g = t.data.geometry as { host: unknown; start: Point };
    store.applyEdit([
      { id: FT, value: { ...t, data: { ...t.data, geometry: { ...g, start: { x: 3, y: 0 } } } } },
    ] as never);
    expect(uprightXs(segsOf(tileLines(scene.meshOf(ROOM), FT)))).toEqual([
      3, 15, 27, 39, 51, 63, 75, 87, 99, 111,
    ]);
    scene.dispose();
  });

  it('over 20,000 tiles no lines are drawn and the wall keeps its plain face', () => {
    // 1/2" tiles on 120" x 96": 240 x 192 = 46,080.
    const store = createModelStore({ objects: model([[WT, wallTile({ x: 0, y: 0 }, 0.5)]]) });
    const scene = createScene3d({ store });
    expect(scene.meshOf(A)).toBeDefined();
    expect(tileLines(scene.meshOf(A), WT)).toEqual([]);
    scene.dispose();
  });

  it('the tile lines are not counted as meshes', () => {
    const plain = createScene3d({ store: createModelStore({ objects: model() }) });
    const tiled = createScene3d({
      store: createModelStore({
        objects: model([
          [WT, wallTile({ x: 0, y: 0 })],
          [FT, floorTile({ x: 0, y: 0 })],
        ]),
      }),
    });
    expect(tiled.stats()).toEqual(plain.stats());
    plain.dispose();
    tiled.dispose();
  });
});
