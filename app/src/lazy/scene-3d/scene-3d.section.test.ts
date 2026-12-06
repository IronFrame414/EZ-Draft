// EZD-1004 (AC-EZD-1004-1 "Flip reverses the kept side"; S07 Controls "Section": "Display only";
// vault/build/assumptions/EZD-1004.md Settled rows): the section plane in the 3D scene. The model is EZD-1002's
// 120" x 96" room of default walls (96" high, 4.5" thick inside the room) drawn clockwise from the origin: wall A on
// the west (x 0..4.5), B on the north (y 91.5..96), C on the east, D on the south (y 0..4.5). The Home camera sits to
// the south-west, so a new section cuts away the south-west side of the centre (60, 48, 48).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import { LineSegments, Mesh, Vector3, type Material, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const A = '20000000-0000-4000-8000-00000000000a';
const B = '20000000-0000-4000-8000-00000000000b';
const C = '20000000-0000-4000-8000-00000000000c';
const D = '20000000-0000-4000-8000-00000000000d';
const E = '20000000-0000-4000-8000-00000000000e';

function wall(start: Point, end: Point): ObjectValue {
  const made = createWallData({
    start,
    end,
    level: FLOOR,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall');
  return { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data as never };
}

function room() {
  return createModelStore({
    objects: new Map<string, ObjectValue>([
      [
        FLOOR,
        {
          type: 'floor',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { name: 'Floor 1', order: 1 },
        },
      ],
      [A, wall({ x: 0, y: 0 }, { x: 0, y: 96 })],
      [B, wall({ x: 0, y: 96 }, { x: 120, y: 96 })],
      [C, wall({ x: 120, y: 96 }, { x: 120, y: 0 })],
      [D, wall({ x: 120, y: 0 }, { x: 0, y: 0 })],
    ]),
  });
}

const materialOf = (o: Object3D | undefined) => (o as Mesh).material as Material;
const frameOf = (o: Object3D) =>
  o.children.find((c) => c.name === 'scene-3d-section') as LineSegments;

// The middle of the south wall D and of the north wall B.
const SOUTH = new Vector3(60, 2, 48);
const NORTH = new Vector3(60, 94, 48);

describe('EZD-1004 the section in the 3D scene', () => {
  it('with no section nothing is clipped', () => {
    const scene = createScene3d({ store: room() });
    expect(scene.section.on()).toBe(false);
    for (const id of [A, B, C, D]) expect(materialOf(scene.meshOf(id)).clippingPlanes).toBeNull();
    expect(frameOf(scene.object).visible).toBe(false);
    scene.dispose();
  });

  it('Section clips every mesh against the one plane through the orbit target and asks for a frame', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    scene.section.toggle();
    for (const id of [A, B, C, D])
      expect(materialOf(scene.meshOf(id)).clippingPlanes).toEqual([scene.section.plane]);
    expect(scene.section.state()!.point).toEqual([60, 48, 48]);
    expect(invalidate).toHaveBeenCalled();
    // The camera's side (south-west) is cut away; the far side is kept.
    expect(scene.section.keeps(SOUTH)).toBe(false);
    expect(scene.section.keeps(NORTH)).toBe(true);
    scene.dispose();
  });

  it('AC-EZD-1004-1 Flip reverses the kept side: the plane the meshes clip against turns over', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    scene.section.toggle();
    const plane = materialOf(scene.meshOf(D)).clippingPlanes![0]!;
    // three keeps what is on the plane's positive side.
    expect(plane.distanceToPoint(SOUTH)).toBeLessThan(0);
    expect(plane.distanceToPoint(NORTH)).toBeGreaterThan(0);
    const before = plane.distanceToPoint(NORTH);

    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    scene.section.flip();
    const flipped = materialOf(scene.meshOf(D)).clippingPlanes![0]!;
    expect(flipped.distanceToPoint(SOUTH)).toBeGreaterThan(0);
    expect(flipped.distanceToPoint(NORTH)).toBeLessThan(0);
    // The same plane, turned over: the same distances with the other sign.
    expect(flipped.distanceToPoint(NORTH)).toBeCloseTo(-before, 9);
    expect(flipped.distanceToPoint(new Vector3(60, 48, 48))).toBeCloseTo(0, 9);
    expect(invalidate).toHaveBeenCalled();
    scene.dispose();
  });

  it('Section again clears it: nothing is clipped', () => {
    const scene = createScene3d({ store: room() });
    scene.section.toggle();
    scene.section.toggle();
    for (const id of [A, B, C, D]) expect(materialOf(scene.meshOf(id)).clippingPlanes).toBeNull();
    expect(frameOf(scene.object).visible).toBe(false);
    scene.dispose();
  });

  it('pick skips what is cut away, on either side of a flip', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    scene.navigation.cube('top');
    // Looking down, the plane faces north through y = 48. Down onto the top of the west wall, south and north of it.
    scene.section.toggle();
    const at = (y: number) => {
      const p = new Vector3(2, y, 96).project(scene.camera);
      return scene.pick({ x: p.x, y: p.y });
    };
    expect(at(20)).toBeNull();
    expect(at(70)!.z).toBeCloseTo(96, 6);
    scene.section.flip();
    expect(at(20)!.z).toBeCloseTo(96, 6);
    expect(at(70)).toBeNull();
    scene.section.toggle();
    expect(at(20)).not.toBeNull();
    expect(at(70)).not.toBeNull();
    scene.dispose();
  });

  it('a frame shows where the plane is: on the plane, around the model, and not part of the model\'s box', () => {
    const scene = createScene3d({ store: room() });
    scene.setSize({ width: 800, height: 600 });
    scene.section.toggle();
    scene.section.align('front');
    const frame = frameOf(scene.object);
    expect(frame).toBeInstanceOf(LineSegments);
    expect(frame.visible).toBe(true);
    const at = frame.geometry.getAttribute('position');
    // 4 sides. The plane is y = 48; the model's box is x 0..120, z 0..96, with a 12" margin.
    expect(at.count).toBe(8);
    const xs: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < at.count; i++) {
      expect(at.getY(i)).toBeCloseTo(48, 6);
      xs.push(at.getX(i));
      zs.push(at.getZ(i));
    }
    expect(Math.min(...xs)).toBeCloseTo(-12, 6);
    expect(Math.max(...xs)).toBeCloseTo(132, 6);
    expect(Math.min(...zs)).toBeCloseTo(-12, 6);
    expect(Math.max(...zs)).toBeCloseTo(108, 6);
    const b = scene.bounds();
    expect([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]).toEqual([0, 0, 0, 120, 96, 96]);
    // It follows the plane.
    scene.section.move(10);
    expect(frame.geometry.getAttribute('position').getY(0)).toBeCloseTo(58, 6);
    scene.dispose();
  });

  it('a wall drawn while there is a section is clipped too, and the section is not written to the model', () => {
    const store = room();
    const scene = createScene3d({ store });
    scene.section.toggle();
    store.applyEdit([{ id: E, value: wall({ x: 60, y: 0 }, { x: 60, y: 96 }) }]);
    expect(materialOf(scene.meshOf(E)).clippingPlanes).toEqual([scene.section.plane]);
    // Display only: flipping, moving and clearing the section leave the model as it was.
    const objects = store.getState().objects;
    scene.section.flip();
    scene.section.move(12);
    scene.section.align('right');
    scene.section.toggle();
    expect(store.getState().objects).toBe(objects);
    scene.dispose();
  });
});
