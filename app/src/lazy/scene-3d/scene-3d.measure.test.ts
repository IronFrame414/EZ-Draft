// EZD-1012 (AC-EZD-1012-1 "A measured wall length matches the plan"; vault/build/assumptions/EZD-1012.md Settled
// "Wall 12' 6" end to end reads 12' 6", as on Plan", "snaps to mesh vertices and edges"): the scene's snapped pick.
// One 12' 6" (150") wall from the origin along +x, seen from the TOP view; a point a pixel inside the wall's top face
// near each end snaps to that end's top corner, and the two read 12' 6".
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { measureText3d } from './measure';
import { createScene3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';

function store() {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 150, y: 0 },
    level: FLOOR,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall');
  return createModelStore({
    objects: new Map<string, ObjectValue>([
      [FLOOR, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }],
      [
        '20000000-0000-4000-8000-00000000000a',
        { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data as never },
      ],
    ]),
  });
}

const W = 800;
const H = 600;

describe('EZD-1012 the scene snapped pick', () => {
  it("snaps a press near each end to the wall's top corners; the two read 12' 6\"", () => {
    const scene = createScene3d({ store: store() });
    scene.setSize({ width: W, height: H });
    scene.navigation.cube('top');
    const b = scene.bounds();
    expect(b.max.x - b.min.x).toBe(150);
    // The ndc of the screen point one px inward (toward the wall's middle) from a corner's screen point.
    const inward = (x: number, y: number, dx: number, dy: number) => {
      const p = new Vector3(x, y, b.max.z).project(scene.camera);
      const px = ((p.x + 1) / 2) * W + dx;
      const py = ((1 - p.y) / 2) * H + dy;
      return { x: (px / W) * 2 - 1, y: 1 - (py / H) * 2 };
    };
    // The wall's face line at y 0 is one of the box's y sides; the thickness runs to the other.
    const lineY = Math.abs(b.min.y) < 1e-9 ? b.min.y : b.max.y;
    const toward = new Vector3(75, (b.min.y + b.max.y) / 2, b.max.z).project(scene.camera);
    const at0 = new Vector3(0, lineY, b.max.z).project(scene.camera);
    const sy = Math.sign(at0.y - toward.y); // ndc up is screen down's opposite
    const a = scene.pickSnap(inward(0, lineY, 1, sy));
    const z = scene.pickSnap(inward(150, lineY, -1, sy));
    expect(a?.kind).toBe('vertex');
    expect(z?.kind).toBe('vertex');
    expect(a!.point.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, lineY, b.max.z]);
    expect(z!.point.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([150, lineY, b.max.z]);
    expect(measureText3d(a!.point, z!.point)).toBe('12\' 6"');
    scene.dispose();
  });

  it('the Measure tool is off at first and off again when the scene is disposed', () => {
    const scene = createScene3d({ store: store() });
    expect(scene.measure.on()).toBe(false);
    scene.measure.set(true);
    scene.dispose();
    expect(scene.measure.on()).toBe(false);
  });
});
