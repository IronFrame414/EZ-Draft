// EZD-1007 (AC-EZD-1007-1 "A finish applied to a wall shows as its texture"; S07 Controls "Click object", "Apply
// finish", "Right-click object ... Hide"; vault/build/assumptions/EZD-1007.md Settled "Walls have no finish field",
// "Picking"). Expected values are worked by hand: a 120" x 96" room of default walls (4.5" thick inside the room, 96"
// high) drawn clockwise from the origin, as in scene-3d.ceiling.test.ts. The west wall A runs (0,0) to (0,96)
// walking north, so its left face is x = 0 (outside) and its right face x = 4.5 (inside the room); the east wall C runs
// (120,96) to (120,0) walking south, so its left face is x = 120 (outside) and its right face x = 115.5. The catalog
// is a stub (rule 5): CAT1 has a texture, CAT2 a thumbnail.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import { Vector3, type Mesh, type MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { FINISH_SKIN_IN, NO_WALL_FINISH, createScene3d, wallFaceFinish, type Finish3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const A = '20000000-0000-4000-8000-00000000000a';
const B = '20000000-0000-4000-8000-00000000000b';
const C = '20000000-0000-4000-8000-00000000000c';
const D = '20000000-0000-4000-8000-00000000000d';
const ROOM = '40000000-0000-4000-8000-000000000001';
const CAT1 = 'c0000000-0000-4000-8000-000000000001';
const CAT2 = 'c0000000-0000-4000-8000-000000000002';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wallValue(start: Point, end: Point, finish?: { left: string | null; right: string | null }) {
  const made = createWallData({ start, end, level: FLOOR, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  const data = made.data;
  return v(
    'wall',
    finish === undefined ? data : { ...data, attributes: { ...data.attributes, finishItemId: finish } },
  );
}

function roomValue(extra: Record<string, unknown> = {}) {
  return v('room', {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 0, y: 96 },
        { x: 120, y: 96 },
        { x: 120, y: 0 },
      ],
    },
    status: 'existing',
    level: FLOOR,
    attributes: { ...newRoomAttributes('Family room'), ...extra },
    closureOverride: null,
  });
}

function model(aFinish?: { left: string | null; right: string | null }, room = roomValue()) {
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    [A, wallValue({ x: 0, y: 0 }, { x: 0, y: 96 }, aFinish)],
    [B, wallValue({ x: 0, y: 96 }, { x: 120, y: 96 })],
    [C, wallValue({ x: 120, y: 96 }, { x: 120, y: 0 })],
    [D, wallValue({ x: 120, y: 0 }, { x: 0, y: 0 })],
    [ROOM, room],
  ]);
}

function stubCatalog() {
  const texture = { name: 'texture', width: 512, height: 512 };
  const thumb = { name: 'thumb', width: 256, height: 256 };
  const items: Record<string, Finish3d> = {
    [CAT1]: { image: texture, height: null },
    [CAT2]: { image: thumb, height: null },
  };
  const asked: string[] = [];
  const waiting: (() => void)[] = [];
  const finishes = (id: string) => {
    asked.push(id);
    return new Promise<Finish3d | null>((resolve) => waiting.push(() => resolve(items[id] ?? null)));
  };
  const arrive = async () => {
    for (const go of waiting.splice(0)) go();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { finishes, asked, arrive, texture, thumb };
}

const skinOf = (scene: ReturnType<typeof createScene3d>, id: string, face: 'left' | 'right') =>
  scene.meshOf(id)?.children.find((c) => c.userData.face === face) as Mesh | undefined;

const xs = (mesh: Mesh) => {
  const p = mesh.geometry.getAttribute('position');
  const out = new Set<number>();
  for (let i = 0; i < p.count; i++) out.add(Math.round(p.getX(i) * 1e6) / 1e6);
  return [...out];
};

describe('EZD-1007 a finish on a wall face, floor or ceiling', () => {
  it('AC-EZD-1007-1: a finish applied to a wall face shows as its texture on that face only', async () => {
    const catalog = stubCatalog();
    const store = createModelStore({ objects: model() });
    const scene = createScene3d({ store, finishes: catalog.finishes });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    expect(scene.finishShown(A, 'right')).toBe(false);
    expect(catalog.asked).toEqual([]);

    // Apply: the wall's right face takes CAT1.
    const wall = store.getState().objects.get(A)!;
    const attrs = wall.data.attributes as Record<string, unknown>;
    store.applyEdit([
      {
        id: A,
        value: {
          ...wall,
          data: { ...wall.data, attributes: { ...attrs, finishItemId: { left: null, right: CAT1 } } },
        },
      },
    ] as never);
    // Geometry first: the face waits for its texture.
    expect(catalog.asked).toEqual([CAT1]);
    expect(scene.finishShown(A, 'right')).toBe(false);
    await catalog.arrive();
    expect(scene.finishShown(A, 'right')).toBe(true);
    expect(scene.finishShown(A, 'left')).toBe(false);
    const skin = skinOf(scene, A, 'right')!;
    expect((skin.material as MeshLambertMaterial).map!.image).toBe(catalog.texture);
    // The skin lies on the right face (x = 4.5), a skin's width into the room.
    expect(xs(skin)).toEqual([4.5 + FINISH_SKIN_IN]);
    expect(skin.geometry.getAttribute('uv')).toBeDefined();
    // The other walls keep the generic material.
    for (const id of [B, C, D]) expect(scene.meshOf(id)!.children).toHaveLength(0);
    scene.dispose();
  });

  it('a left-face finish lies on the outside face (x = 0); taking it off drops the skin', async () => {
    const catalog = stubCatalog();
    const store = createModelStore({ objects: model({ left: CAT2, right: null }) });
    const scene = createScene3d({ store, finishes: catalog.finishes });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    await catalog.arrive();
    const skin = skinOf(scene, A, 'left')!;
    expect(xs(skin)).toEqual([-FINISH_SKIN_IN]);
    expect((skin.material as MeshLambertMaterial).map!.image).toBe(catalog.thumb);
    const wall = store.getState().objects.get(A)!;
    store.applyEdit([
      {
        id: A,
        value: {
          ...wall,
          data: {
            ...wall.data,
            attributes: {
              ...(wall.data.attributes as Record<string, unknown>),
              finishItemId: { left: null, right: null },
            },
          },
        },
      },
    ] as never);
    expect(scene.finishShown(A, 'left')).toBe(false);
    expect(scene.meshOf(A)!.children).toHaveLength(0);
    scene.dispose();
  });

  it('a room floor and ceiling finish show as their textures', async () => {
    const catalog = stubCatalog();
    const store = createModelStore({
      objects: model(undefined, roomValue({ floorFinishItemId: CAT1, ceilingFinishItemId: CAT2 })),
    });
    const scene = createScene3d({ store, finishes: catalog.finishes });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    expect(scene.finishShown(ROOM, 'floor')).toBe(false);
    await catalog.arrive();
    expect(scene.finishShown(ROOM, 'floor')).toBe(true);
    expect(scene.finishShown(ROOM, 'ceiling')).toBe(true);
    expect(((scene.meshOf(ROOM) as Mesh).material as MeshLambertMaterial).map!.image).toBe(
      catalog.texture,
    );
    expect(((scene.ceilingOf(ROOM) as Mesh).material as MeshLambertMaterial).map!.image).toBe(
      catalog.thumb,
    );
    scene.dispose();
  });
});

describe('EZD-1007 a floor finish is under no layer row', () => {
  // S07 Layout "Layers (visibility, opacity)"; EZD-1005: floors have no row, so the Walls row's opacity must not
  // reach a floor that wears the same catalog item as a wall face.
  it('the same item on a wall face and a floor: the Walls row at 75% leaves the floor at 1', async () => {
    const catalog = stubCatalog();
    const store = createModelStore({
      objects: model({ left: null, right: CAT1 }, roomValue({ floorFinishItemId: CAT1 })),
    });
    const scene = createScene3d({ store, finishes: catalog.finishes });
    // EZD-3072: selections show only with finishes on.
    scene.display.setFinishes(true);
    await catalog.arrive();
    const floor = () => (scene.meshOf(ROOM) as Mesh).material as MeshLambertMaterial;
    const skin = () => skinOf(scene, A, 'right')!.material as MeshLambertMaterial;
    expect(scene.finishShown(ROOM, 'floor')).toBe(true);
    expect(scene.finishShown(A, 'right')).toBe(true);
    expect(floor()).not.toBe(skin());
    scene.layers.cycleOpacity('walls');
    expect(scene.layers.list().find((l) => l.id === 'walls')!.opacity).toBe(0.75);
    expect(skin().opacity).toBe(0.75);
    expect(floor().opacity).toBe(1);
    expect(floor().transparent).toBe(false);
    expect(floor().depthWrite).toBe(true);
    // The Walls row counts its own materials only.
    expect(scene.layers.materialOpacities('walls').every((o) => o === 0.75)).toBe(true);
    scene.dispose();
  });
});

describe('EZD-1007 wallFaceFinish', () => {
  it('reads absent as no finish on either face', () => {
    expect(wallFaceFinish({})).toEqual({ left: null, right: null });
    expect(wallFaceFinish({ finishItemId: null })).toBe(NO_WALL_FINISH);
    expect(wallFaceFinish({ finishItemId: { left: CAT1, right: null } })).toEqual({ left: CAT1, right: null });
  });
});

describe('EZD-1007 picking and Hide', () => {
  // The RIGHT view looks west along -x; the point (120, 48, 48) is on the east wall's outside face.
  const atEastWall = (scene: ReturnType<typeof createScene3d>) => {
    scene.setSize({ width: 800, height: 600 });
    scene.navigation.cube('right');
    const p = new Vector3(120, 48, 48).project(scene.camera);
    return { x: p.x, y: p.y };
  };

  it('a click names the nearest wall and its face; nothing behind a wall is offered', () => {
    const scene = createScene3d({ store: createModelStore({ objects: model() }) });
    const hits = scene.pickObjects(atEastWall(scene));
    expect(hits.map((h) => [h.id, h.type, h.surface])).toEqual([[C, 'wall', 'left']]);
    scene.dispose();
  });

  it('Hide takes the object out of the view and the picks for the session; Show hidden brings it back', () => {
    const scene = createScene3d({ store: createModelStore({ objects: model() }) });
    const at = atEastWall(scene);
    scene.hidden.hide(C);
    expect(scene.hidden.count()).toBe(1);
    expect(scene.meshOf(C)!.visible).toBe(false);
    // Through the hidden east wall, the west wall's inside (right) face.
    expect(scene.pickObjects(at).map((h) => [h.id, h.surface])).toEqual([[A, 'right']]);
    scene.hidden.showAll();
    expect(scene.hidden.count()).toBe(0);
    expect(scene.meshOf(C)!.visible).toBe(true);
    expect(scene.pickObjects(at)[0]!.id).toBe(C);
    scene.dispose();
  });
});
