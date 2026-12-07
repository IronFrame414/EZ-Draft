// EZD-1022 (Q-0776; AC-EZD-1022-1, -2, -3; vault/build/assumptions/EZD-1022.md Settled "Floor-to-floor height
// storage", "Wording for Josh"): every floor in 3D, stacked. Expected values from the criteria: floor 1 at a typed
// 9'-1 1/8" (109 1/8") puts floor 2's walls at 109 1/8"; with none typed, floor 2 stands on floor 1's tallest wall, or
// on the Defaults wall height (96", registry wall_height) when floor 1 has no walls; hiding floor 2 in Layers hides
// only floor 2's objects, and its opacity steps 100 → 75 → 50 → 25% as the other rows (EZD-1005).
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import { Box3, Vector3, type Mesh, type MeshLambertMaterial } from 'three';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { Layers3d } from './Layers3d';
import { createScene3d } from './scene';

const F1 = '10000000-0000-4000-8000-000000000001';
const F2 = '10000000-0000-4000-8000-000000000002';
const W1 = '20000000-0000-4000-8000-000000000001';
const W1B = '20000000-0000-4000-8000-000000000002';
const W2 = '20000000-0000-4000-8000-000000000003';
const R1 = '40000000-0000-4000-8000-000000000001';
const R2 = '40000000-0000-4000-8000-000000000002';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

const floor = (name: string, order: number, heightToNext?: number) =>
  v('floor', heightToNext === undefined ? { name, order } : { name, order, heightToNext });

function wall(start: Point, end: Point, level: string, height = 96): ObjectValue {
  const made = createWallData({ start, end, level, thicknessSide: 'right', status: 'existing' });
  if (!made.ok) throw new Error('wall');
  const data = made.data as unknown as { attributes: Record<string, unknown> };
  return v('wall', { ...data, attributes: { ...data.attributes, height } });
}

const room = (level: string) =>
  v('room', {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 0, y: 96 },
        { x: 120, y: 96 },
        { x: 120, y: 0 },
      ],
    },
    status: 'existing',
    level,
    attributes: newRoomAttributes('Kitchen'),
    closureOverride: null,
  });

// Floor 1: two walls (96" and 108"), a room; floor 2: one wall 200" north and a room.
function objects(heightToNext?: number, floor1Walls = true): Map<string, ObjectValue> {
  const m = new Map<string, ObjectValue>([
    [F1, floor('Floor 1', 1, heightToNext)],
    [F2, floor('Upstairs', 2)],
    [W2, wall({ x: 0, y: 200 }, { x: 150, y: 200 }, F2)],
    [R1, room(F1)],
    [R2, room(F2)],
  ]);
  if (floor1Walls) {
    m.set(W1, wall({ x: 0, y: 0 }, { x: 120, y: 0 }, F1, 96));
    m.set(W1B, wall({ x: 120, y: 0 }, { x: 120, y: 96 }, F1, 108));
  }
  return m;
}

const worldBox = (o: unknown) => new Box3().setFromObject(o as Mesh);
const materialOf = (o: unknown) => (o as Mesh).material as MeshLambertMaterial;

describe('EZD-1022 stacked floors in 3D', () => {
  it("AC-EZD-1022-1: floor 1 at a typed 9'-1 1/8\" puts floor 2's walls at 109 1/8\"", () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects(109.125) }) });
    expect(scene.elevationOf(F1)).toBe(0);
    expect(scene.elevationOf(F2)).toBe(109.125);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(109.125);
    expect(worldBox(scene.meshOf(W2)).max.z).toBe(109.125 + 96);
    // Floor 2's room floor and ceiling stand with it; floor 1's stay at 0.
    expect(worldBox(scene.meshOf(R2)).min.z).toBe(109.125);
    expect(worldBox(scene.ceilingOf(R2)).min.z).toBe(109.125 + 96);
    expect(worldBox(scene.meshOf(W1)).min.z).toBe(0);
    expect(worldBox(scene.meshOf(R1)).min.z).toBe(0);
    // Fit and Home read the stacked model.
    expect(scene.bounds().max.z).toBe(109.125 + 96);
    scene.dispose();
  });

  it("AC-EZD-1022-2: none typed, floor 2 stands on floor 1's tallest wall", () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    expect(scene.elevationOf(F2)).toBe(108);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(108);
    scene.dispose();
  });

  it('AC-EZD-1022-2: none typed and no walls on floor 1, floor 2 stands on the Defaults wall height', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects(undefined, false) }) });
    expect(scene.elevationOf(F2)).toBe(96);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(96);
    // The company's own wall height, once the editor gives it.
    scene.setWallHeight(100);
    expect(scene.elevationOf(F2)).toBe(100);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(100);
    scene.dispose();
  });

  it('a typed height moves the floors above without rebuilding a mesh, and clearing it goes back to the walls', () => {
    const store = createModelStore({ objects: objects() });
    const scene = createScene3d({ store });
    const mesh = scene.meshOf(W2);
    store.applyEdit([{ id: F1, value: floor('Floor 1', 1, 120) }]);
    expect(scene.meshOf(W2)).toBe(mesh);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(120);
    store.applyEdit([{ id: F1, value: floor('Floor 1', 1) }]);
    expect(worldBox(scene.meshOf(W2)).min.z).toBe(108);
    scene.dispose();
  });

  it('a pick snaps to a corner of a wall on the upper floor at its stacked height', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects(109.125) }) });
    const W = 800;
    const H = 600;
    scene.setSize({ width: W, height: H });
    scene.navigation.cube('top');
    const top = 109.125 + 96;
    const b = worldBox(scene.meshOf(W2));
    const lineY = Math.abs(b.min.y - 200) < 1e-9 ? b.min.y : b.max.y;
    const toward = new Vector3(75, (b.min.y + b.max.y) / 2, top).project(scene.camera);
    const at = new Vector3(150, lineY, top).project(scene.camera);
    const sy = Math.sign(at.y - toward.y);
    const px = ((at.x + 1) / 2) * W - 1;
    const py = ((1 - at.y) / 2) * H + sy;
    const snap = scene.pickSnap({ x: (px / W) * 2 - 1, y: 1 - (py / H) * 2 });
    expect(snap?.kind).toBe('vertex');
    expect(snap!.point.map((n) => Math.round(n * 1e6) / 1e6)).toEqual([150, lineY, top]);
    scene.dispose();
  });

  it('AC-EZD-1022-3: hiding floor 2 hides only floor 2; its opacity steps as the other rows and multiplies them', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects(109.125) }) });
    expect(scene.layers.floors()).toEqual([
      { id: F1, name: 'Floor 1', visible: true, opacity: 1 },
      { id: F2, name: 'Upstairs', visible: true, opacity: 1 },
    ]);
    scene.layers.setFloor(F2, { visible: false });
    for (const id of [W2, R2]) expect(scene.meshOf(id)!.visible).toBe(false);
    expect(scene.ceilingOf(R2)!.visible).toBe(false);
    for (const id of [W1, W1B, R1]) expect(scene.meshOf(id)!.visible).toBe(true);
    expect(scene.ceilingOf(R1)!.visible).toBe(true);
    // Floor 1 alone is the box Fit reads.
    expect(scene.bounds().max.z).toBe(108);
    scene.layers.setFloor(F2, { visible: true });
    expect(scene.meshOf(W2)!.visible).toBe(true);

    // 100 → 75 → 50%: floor 2's materials only; floor 1's stay opaque.
    scene.layers.cycleFloorOpacity(F2);
    scene.layers.cycleFloorOpacity(F2);
    expect(scene.layers.floors()[1]!.opacity).toBe(0.5);
    const f2 = scene.layers.floorMaterialOpacities(F2);
    expect(f2.length).toBeGreaterThan(0);
    for (const o of f2) expect(o).toBe(0.5);
    for (const o of scene.layers.floorMaterialOpacities(F1)) expect(o).toBe(1);
    expect(materialOf(scene.meshOf(W2)).opacity).toBe(0.5);
    expect(materialOf(scene.meshOf(R2)).opacity).toBe(0.5);
    expect(materialOf(scene.meshOf(W1)).opacity).toBe(1);
    // With Walls + openings at 50% too, floor 2's walls are at 0.25 and floor 1's at 0.5; floor 2's room floor
    // (under no type row) stays at its floor's 0.5.
    scene.layers.set('walls', { opacity: 0.5 });
    expect(materialOf(scene.meshOf(W2)).opacity).toBe(0.25);
    expect(materialOf(scene.meshOf(W1)).opacity).toBe(0.5);
    expect(materialOf(scene.meshOf(R2)).opacity).toBe(0.5);
    // A value the rows never take is refused; an id that is not a floor row changes nothing.
    scene.layers.setFloor(F2, { opacity: 0.3 });
    expect(scene.layers.floors()[1]!.opacity).toBe(0.5);
    scene.layers.setFloor(W1, { visible: false });
    expect(scene.meshOf(W1)!.visible).toBe(true);
    scene.dispose();
  });

  it('a one-floor project has its one floor row; the Layers panel lists a row per floor, by name, after the type rows', () => {
    const one = new Map(objects());
    one.delete(F2);
    one.delete(W2);
    one.delete(R2);
    const single = createScene3d({ store: createModelStore({ objects: one }) });
    expect(single.layers.floors()).toEqual([{ id: F1, name: 'Floor 1', visible: true, opacity: 1 }]);
    single.dispose();

    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    scene.layers.setFloor(F2, { visible: false });
    scene.layers.cycleFloorOpacity(F1);
    const out = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <Layers3d scene={scene} />
      </MessagesProvider>,
    );
    const names = [...out.matchAll(/<span class="[^"]*name[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(names.slice(-2)).toEqual(['Floor 1', 'Upstairs']);
    expect(out).toMatch(new RegExp(`data-testid="scene-3d-floor-${F2}" data-visible="false"`));
    expect(out).toContain('aria-label="Show Upstairs"');
    expect(out).toContain('aria-label="Floor 1 opacity 75%, click to change"');
    expect(out).toMatch(new RegExp(`data-testid="scene-3d-floor-opacity-${F1}"[^>]*>75%<`));
    scene.dispose();
  });
});
