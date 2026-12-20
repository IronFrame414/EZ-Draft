// EZD-1004 (S07 Controls "Shaded / Lines / X-ray": "Display mode. One active. Display only."; S07 Decision 6;
// vault/build/assumptions/EZD-1004.md Settled "Lines and X-ray": "Lines draws edge lines only; X-ray draws every
// surface at 30% opacity with edges; display only, one mode active"). The model is EZD-1002's 120" x 96" room of four
// default walls; a wall with no opening is a box, so its edge lines are a box's 12.
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import { LineSegments, Mesh, type Material, type Object3D } from 'three';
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
const WALLS = [A, B, C, D];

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
const edgesOf = (o: Object3D | undefined) =>
  (o?.children ?? []).filter((c): c is LineSegments => c instanceof LineSegments);
// The frame probe: the scene's one mesh with no corners.
const probeOf = (o: Object3D) =>
  o.children.find(
    (c): c is Mesh => c instanceof Mesh && c.geometry.getAttribute('position').count === 0,
  )!;

describe('EZD-1004 the 3D display modes', () => {
  it('starts Shaded: opaque surfaces and no edge lines', () => {
    const scene = createScene3d({ store: room() });
    expect(scene.display.mode()).toBe('shaded');
    for (const id of WALLS) {
      const m = materialOf(scene.meshOf(id));
      expect(m.visible).toBe(true);
      expect(m.transparent).toBe(false);
      expect(m.opacity).toBe(1);
      expect(edgesOf(scene.meshOf(id))).toHaveLength(0);
    }
    scene.dispose();
  });

  // EZD-3072: the Lines style now draws opaque white faces with the edges (2.5D build spec "3D view"), not edges only.
  it('Lines draws white faces and every mesh has its edges', () => {
    const scene = createScene3d({ store: room() });
    const invalidate = vi.fn();
    scene.setInvalidate(invalidate);
    scene.display.set('lines');
    expect(scene.display.mode()).toBe('lines');
    for (const id of WALLS) {
      expect(materialOf(scene.meshOf(id)).visible).toBe(true);
      expect(materialOf(scene.meshOf(id)).depthWrite).toBe(true);
      const edges = edgesOf(scene.meshOf(id));
      expect(edges).toHaveLength(1);
      expect(edges[0]!.visible).toBe(true);
      // A box: 12 edges, two ends each.
      expect(edges[0]!.geometry.getAttribute('position').count).toBe(24);
    }
    expect(invalidate).toHaveBeenCalled();
    // The model's box and the camera's Fit still read the meshes.
    const b = scene.bounds();
    expect([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]).toEqual([0, 0, 0, 120, 96, 96]);
    scene.dispose();
  });

  it('X-ray draws every surface at 30% opacity, with the edges', () => {
    const scene = createScene3d({ store: room() });
    scene.display.set('xray');
    for (const id of WALLS) {
      const m = materialOf(scene.meshOf(id));
      expect(m.visible).toBe(true);
      expect(m.transparent).toBe(true);
      expect(m.opacity).toBe(0.3);
      // See-through surfaces do not hide each other.
      expect(m.depthWrite).toBe(false);
      const edges = edgesOf(scene.meshOf(id));
      expect(edges).toHaveLength(1);
      expect(edges[0]!.visible).toBe(true);
    }
    scene.dispose();
  });

  it('one mode is active: going back to Shaded puts the surfaces back and hides the edges', () => {
    const scene = createScene3d({ store: room() });
    scene.display.set('xray');
    scene.display.set('lines');
    scene.display.set('shaded');
    expect(scene.display.mode()).toBe('shaded');
    for (const id of WALLS) {
      const m = materialOf(scene.meshOf(id));
      expect(m.visible).toBe(true);
      expect(m.transparent).toBe(false);
      expect(m.opacity).toBe(1);
      expect(m.depthWrite).toBe(true);
      for (const e of edgesOf(scene.meshOf(id))) expect(e.visible).toBe(false);
    }
    scene.dispose();
  });

  it('tells its listeners when the mode changes, not when the same mode is pressed again', () => {
    const scene = createScene3d({ store: room() });
    const listener = vi.fn();
    const off = scene.display.subscribe(listener);
    scene.display.set('lines');
    scene.display.set('lines');
    scene.display.set('xray');
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    scene.display.set('shaded');
    expect(listener).toHaveBeenCalledTimes(2);
    scene.dispose();
  });

  it('a wall drawn while Lines is on gets its edges; a moved wall gets new ones', () => {
    const store = room();
    const scene = createScene3d({ store });
    scene.display.set('lines');
    store.applyEdit([{ id: E, value: wall({ x: 60, y: 0 }, { x: 60, y: 96 }) }]);
    expect(edgesOf(scene.meshOf(E))).toHaveLength(1);
    expect(edgesOf(scene.meshOf(E))[0]!.visible).toBe(true);
    const before = edgesOf(scene.meshOf(E))[0]!;
    store.applyEdit([{ id: E, value: wall({ x: 72, y: 0 }, { x: 72, y: 96 }) }]);
    const after = edgesOf(scene.meshOf(E));
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before);
    scene.dispose();
  });

  it('frames are still counted in Lines: the frame probe keeps a drawn material', () => {
    const scene = createScene3d({ store: room() });
    const probe = probeOf(scene.object);
    const shaded = probe.material;
    scene.display.set('lines');
    expect((probe.material as Material).visible).toBe(true);
    scene.display.set('shaded');
    expect(probe.material).toBe(shaded);
    scene.dispose();
  });

  it('the edge lines are cut by the section with the surfaces', () => {
    const scene = createScene3d({ store: room() });
    scene.display.set('lines');
    const edges = edgesOf(scene.meshOf(A))[0]!;
    expect((edges.material as Material).clippingPlanes).toBeNull();
    scene.section.toggle();
    expect((edges.material as Material).clippingPlanes).toEqual([scene.section.plane]);
    scene.section.toggle();
    expect((edges.material as Material).clippingPlanes).toBeNull();
    scene.dispose();
  });

  it('the mode is display only: the model is not changed', () => {
    const store = room();
    const scene = createScene3d({ store });
    const objects = store.getState().objects;
    scene.display.set('lines');
    scene.display.set('xray');
    expect(store.getState().objects).toBe(objects);
    scene.dispose();
  });
});
