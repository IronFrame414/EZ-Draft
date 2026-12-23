// EZD-3042 (AC-EZD-3042-1 to -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Layers" and
// "3D view": "Demo items are hidden; 3D shows the proposed condition"; audit decision row 2 keeps Ceiling, Beams and
// Scan mesh). The model is the sample kitchen (geometry fixtures/sample-kitchen.ts): five wall cabinets, base boxes and
// two tall boxes, a door, a window and the 90" demo wall. Expected names and order come from the spec's Layers table;
// expected counts from the AC text.
import {
  SAMPLE_KITCHEN_DEMO_WALL_LENGTH,
  sampleKitchenModel,
  type StoredObject,
} from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { Box3, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { Layers3d } from './Layers3d';
import { createScene3d } from './scene';

const kitchen = sampleKitchenModel();
const objects = () =>
  new Map<string, ObjectValue>(
    kitchen.map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );
const attrs = (o: StoredObject) =>
  (o.data as { attributes?: Record<string, unknown> }).attributes ?? {};
const boxes = (boxType: string) =>
  kitchen.filter((o) => o.type === 'cabinet_box' && attrs(o).boxType === boxType).map((o) => o.id);
const openings = (kind: string) =>
  kitchen.filter((o) => o.type === 'opening' && attrs(o).kind === kind).map((o) => o.id);
const demoWalls = kitchen.filter(
  (o) => o.type === 'wall' && (o.data as { status?: string }).status === 'demo',
);

// Drawn: the object's mesh or group and every parent up to the scene are visible.
const drawn = (node: Object3D | undefined): boolean => {
  if (node === undefined) return false;
  for (let n: Object3D | null = node; n !== null; n = n.parent) if (!n.visible) return false;
  return true;
};

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );
const TEN = [
  'Walls',
  'Demo',
  'Doors and windows',
  'Base cabinets',
  'Wall cabinets',
  'Tall cabinets',
  'Electrical',
  'Lighting',
  'Plumbing',
  'Dimensions',
];

describe('EZD-3042 AC-EZD-3042-1: the ten layers, then Ceiling, Beams and Scan mesh', () => {
  const namesOf = (out: string) =>
    [...out.matchAll(/<span class="[^"]*name[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);

  it('lists the ten in the spec order with the spec names, then Ceiling and Beams; no Scan mesh without a scan', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    const out = html(<Layers3d scene={scene} />);
    // The floor row (the sample kitchen's one floor) follows the type rows.
    expect(namesOf(out)).toEqual([...TEN, 'Ceiling', 'Faux beams', 'Floor 1']);
    expect(scene.layers.list().map((l) => l.id)).toEqual([
      'walls',
      'demo',
      'doors_windows',
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
      'electrical',
      'lighting',
      'plumbing',
      'dimensions',
      'ceiling',
      'beams',
    ]);
    expect(out).not.toContain('Scan mesh');
    scene.dispose();
  });

  it('adds Scan mesh last when the project has a scan', () => {
    const scene = createScene3d({
      store: createModelStore({ objects: new Map() }),
      scan: () => new Promise(() => {}),
    });
    const out = html(<Layers3d scene={scene} />);
    expect(namesOf(out)).toEqual([...TEN, 'Ceiling', 'Faux beams', 'Scan mesh']);
    scene.dispose();
  });

  it('each row has buttons labelled with its name: the eye and the opacity value', () => {
    const scene = createScene3d({ store: createModelStore({ objects: new Map() }) });
    const out = html(<Layers3d scene={scene} />);
    for (const name of [...TEN, 'Ceiling', 'Faux beams']) {
      const verb = name === 'Demo' ? 'Show' : 'Hide';
      expect(out).toMatch(new RegExp(`<button type="button"[^>]*aria-label="${verb} ${name}"`));
      expect(out).toMatch(
        new RegExp(`<button type="button"[^>]*aria-label="${name} opacity 100%, click to change"`),
      );
    }
    scene.dispose();
  });

  it('the opacity step works per row: Wall cabinets 75% leaves Base cabinets at 100%', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    scene.layers.cycleOpacity('wall_cabinets');
    const row = (id: string) => scene.layers.list().find((l) => l.id === id)!;
    expect(row('wall_cabinets').opacity).toBe(0.75);
    expect(row('base_cabinets').opacity).toBe(1);
    expect(scene.layers.materialOpacities('wall_cabinets').length).toBeGreaterThan(0);
    expect(new Set(scene.layers.materialOpacities('wall_cabinets'))).toEqual(new Set([0.75]));
    expect(new Set(scene.layers.materialOpacities('base_cabinets'))).toEqual(new Set([1]));
    scene.dispose();
  });
});

describe('EZD-3042 AC-EZD-3042-2: each mesh is under its Plan layer', () => {
  it('turning off Wall cabinets hides the five wall cabinets and leaves base and tall cabinets', () => {
    const wall = boxes('wall');
    const others = [
      ...boxes('base'),
      ...boxes('sink_base'),
      ...boxes('drawer_base'),
      ...boxes('tall'),
    ];
    expect(wall).toHaveLength(5);
    expect(boxes('tall').length).toBeGreaterThan(0);
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    for (const id of [...wall, ...others]) expect(drawn(scene.meshOf(id))).toBe(true);
    scene.layers.set('wall_cabinets', { visible: false });
    for (const id of wall) expect(drawn(scene.meshOf(id))).toBe(false);
    for (const id of others) expect(drawn(scene.meshOf(id))).toBe(true);
    scene.layers.set('wall_cabinets', { visible: true });
    for (const id of wall) expect(drawn(scene.meshOf(id))).toBe(true);
    scene.dispose();
  });

  it('turning off Doors and windows hides the door and the window meshes', () => {
    const ids = [...openings('door'), ...openings('window')];
    expect(ids).toHaveLength(2);
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    expect(scene.stats().openings).toBe(2);
    for (const id of ids) expect(drawn(scene.meshOf(id))).toBe(true);
    scene.layers.set('doors_windows', { visible: false });
    for (const id of ids) expect(drawn(scene.meshOf(id))).toBe(false);
    // The walls stay.
    const west = kitchen.find(
      (o) => o.type === 'wall' && (o.data as { status?: string }).status !== 'demo',
    )!;
    expect(drawn(scene.meshOf(west.id))).toBe(true);
    scene.dispose();
  });
});

describe('EZD-3042 AC-EZD-3042-3: Demo is off when 3D opens', () => {
  it('the 90" demo wall is not drawn until Demo is turned on', () => {
    expect(demoWalls).toHaveLength(1);
    expect(SAMPLE_KITCHEN_DEMO_WALL_LENGTH).toBe(90);
    const demo = demoWalls[0]!;
    const g = (
      demo.data as { geometry: { start: { x: number; y: number }; end: { x: number; y: number } } }
    ).geometry;
    expect(Math.hypot(g.end.x - g.start.x, g.end.y - g.start.y)).toBe(90);
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    expect(scene.layers.list().find((l) => l.id === 'demo')!.visible).toBe(false);
    expect(scene.meshOf(demo.id)).toBeDefined();
    expect(drawn(scene.meshOf(demo.id))).toBe(false);
    scene.layers.set('demo', { visible: true });
    expect(drawn(scene.meshOf(demo.id))).toBe(true);
    scene.dispose();
  });

  it('the ten rows are read from and written to the shared session store', () => {
    const shared = createModelLayerState({ demo: { visible: false } });
    const scene = createScene3d({
      store: createModelStore({ objects: objects() }),
      modelLayers: shared,
    });
    // Another panel turns Demo on: the 3D row and the wall follow.
    shared.set('demo', { visible: true });
    expect(scene.layers.list().find((l) => l.id === 'demo')!.visible).toBe(true);
    expect(drawn(scene.meshOf(demoWalls[0]!.id))).toBe(true);
    // The 3D eye writes the store.
    scene.layers.set('wall_cabinets', { visible: false });
    expect(shared.get('wall_cabinets').visible).toBe(false);
    scene.dispose();
  });
});

describe('EZD-3042 AC-EZD-3042-4: a hidden layer cannot be picked', () => {
  it('a click from above on a wall cabinet picks it; with Wall cabinets off it does not', () => {
    const scene = createScene3d({ store: createModelStore({ objects: objects() }) });
    // The room's ceiling is over everything from above; its own row is turned off.
    scene.layers.set('ceiling', { visible: false });
    scene.setSize({ width: 800, height: 600 });
    scene.navigation.cube('top');
    const cab = boxes('wall')[0]!;
    const centre = new Box3().setFromObject(scene.meshOf(cab)!).getCenter(new Vector3());
    const p = centre.project(scene.camera);
    const at = { x: p.x, y: p.y };
    expect(scene.pickObjects(at).map((h) => h.id)).toContain(cab);
    scene.layers.set('wall_cabinets', { visible: false });
    const ids = scene.pickObjects(at).map((h) => h.id);
    expect(ids).not.toContain(cab);
    for (const id of boxes('wall')) expect(ids).not.toContain(id);
    scene.dispose();
  });
});

describe('EZD-3042 a moved wall moves its door leaf without a rebuild (11 rule 6)', () => {
  it('moving the west wall 12" west rebuilds only that wall and the devices it hosts; the door leaf moves with it', () => {
    const door = openings('door')[0]!;
    const host = (kitchen.find((o) => o.id === door)!.data as { geometry: { hostWallId: string } })
      .geometry.hostWallId;
    const store = createModelStore({ objects: objects() });
    const scene = createScene3d({ store });
    const leaf = scene.meshOf(door)!;
    const before = new Box3().setFromObject(leaf);
    const built = scene.stats().built;
    const wall = store.getState().objects.get(host)!;
    const g = wall.data.geometry as {
      start: { x: number; y: number };
      end: { x: number; y: number };
    };
    store.applyEdit([
      {
        id: host,
        value: {
          ...wall,
          data: {
            ...wall.data,
            geometry: {
              start: { x: g.start.x - 12, y: g.start.y },
              end: { x: g.end.x - 12, y: g.end.y },
            },
          },
        },
      },
    ]);
    // EZD-3014b: the west wall hosts the sample kitchen's switch and two receptacles (EZD-3008); a hosted device stands
    // on its wall, so each is rebuilt with it.
    const onHost = kitchen
      .filter((o) => o.type === 'device')
      .filter(
        (o) =>
          (o.data as { geometry: { host?: { wallId?: string } } }).geometry.host?.wallId === host,
      )
      .map((o) => o.id);
    expect(onHost).toHaveLength(3);
    expect(scene.stats().lastRebuilt).toEqual([host, ...onHost]);
    expect(scene.stats().built - built).toBe(4);
    expect(scene.meshOf(door)).toBe(leaf);
    const after = new Box3().setFromObject(leaf);
    expect(after.min.x).toBeCloseTo(before.min.x - 12, 6);
    expect(after.max.x).toBeCloseTo(before.max.x - 12, 6);
    expect(after.min.y).toBeCloseTo(before.min.y, 6);
    expect([after.min.z, after.max.z]).toEqual([before.min.z, before.max.z]);
    scene.dispose();
  });
});
