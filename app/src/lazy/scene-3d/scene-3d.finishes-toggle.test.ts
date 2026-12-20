// EZD-3072 (2.5D build spec "3D view": "Two styles: line drawing (white faces with edges, hidden edges removed) for
// building, and shaded gray for checking massing", "Demo items are hidden", "Selections and colors show only when the
// user turns on finishes"; audit decision 2 "keep what is built" for X-ray; vault/build/assumptions/EZD-3072.md).
// The model is the 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.model.json): the 36" base B36
// wears catalog item c…01 (a texture), the top c…02 (a thumbnail); here the east wall also wears c…01 on both faces.
// The catalog is a stub (rule 5). The neutral gray is the --ez-border token (#dfe2e6) and Lines white is --ez-surface
// (#fff), as the ticket's assumptions file records; a cabinet's own colour is EZD-1001c's --ez-amber-tint.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import {
  Color,
  LineSegments,
  Mesh,
  SRGBColorSpace,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
} from 'three';
import { describe, expect, it } from 'vitest';
import { tokenRgb } from '../../editor/plan/color';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createScene3d, type Finish3d } from './scene';

const fixture = JSON.parse(
  readFileSync(
    path.join(
      process.cwd(),
      '..',
      'packages',
      'geometry',
      'src',
      'scene3d',
      'fixtures',
      'kitchen-3d.model.json',
    ),
    'utf8',
  ),
) as { objects: { id: string; type: string; data: Record<string, unknown> }[] };

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CAT1 = 'c0000000-0000-4000-8000-000000000001';
const CAT2 = 'c0000000-0000-4000-8000-000000000002';
const EAST_WALL = uid(0x12);
const B36 = uid(0x41);
const SB36 = uid(0x42);
const TOP = uid(0x61);
const SHOWER = uid(0x91);
const DEMO = 'd0000000-0000-4000-8000-0000000000de';

const GRAY = 'dfe2e6';
const WHITE = 'ffffff';

function kitchen(extra: [string, ObjectValue][] = []) {
  const objects = new Map<string, ObjectValue>(
    fixture.objects.map((o) => [
      o.id,
      { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data },
    ]),
  );
  const east = objects.get(EAST_WALL)!;
  const data = east.data as { attributes?: Record<string, unknown> };
  objects.set(EAST_WALL, {
    ...east,
    data: {
      ...data,
      attributes: { ...data.attributes, finishItemId: { left: CAT1, right: CAT1 } },
    },
  } as ObjectValue);
  for (const [id, v] of extra) objects.set(id, v);
  return objects;
}

function stubCatalog() {
  const texture = { name: 'texture', width: 512, height: 512 };
  const thumb = { name: 'thumb', width: 256, height: 256 };
  const items: Record<string, Finish3d> = {
    [CAT1]: { image: texture, height: null },
    [CAT2]: { image: thumb, height: null },
  };
  const finishes = (id: string) => Promise.resolve(items[id] ?? null);
  return { finishes, texture, thumb };
}

async function scene3d(extra: [string, ObjectValue][] = []) {
  const catalog = stubCatalog();
  const scene = createScene3d({
    store: createModelStore({ objects: kitchen(extra) }),
    finishes: catalog.finishes,
  });
  // The catalog's answers are in.
  await new Promise((r) => setTimeout(r, 0));
  return { scene, catalog };
}

const meshesOf = (o: Object3D | undefined) =>
  (o?.children ?? []).filter((c): c is Mesh => c instanceof Mesh);
const materialOf = (o: Object3D | undefined) => {
  if (o instanceof Mesh) return o.material as MeshLambertMaterial;
  return meshesOf(o)[0]!.material as MeshLambertMaterial;
};
const skinsOf = (o: Object3D | undefined) =>
  meshesOf(o).filter((c) => c.userData.face !== undefined);
const hex = (m: MeshLambertMaterial) => m.color.getHexString();
const tokenHex = (name: `--ez-${string}`) => {
  const { r, g, b } = tokenRgb(name);
  return new Color().setRGB(r, g, b, SRGBColorSpace).getHexString();
};
// Every surface material the scene draws for the model: the walls' and floors' meshes and each object group's.
const surfacesOf = (scene: Awaited<ReturnType<typeof scene3d>>['scene']) => {
  const out: MeshLambertMaterial[] = [];
  scene.object.traverse((n) => {
    if (
      n instanceof Mesh &&
      n.geometry.getAttribute('position').count > 0 &&
      n.userData.face === undefined
    )
      out.push(n.material as MeshLambertMaterial);
  });
  return out;
};

describe('EZD-3072 the Finishes toggle', () => {
  it('AC-EZD-3072-1: off, a wall and a cabinet with selections are the neutral gray; on, their selections; off, gray again', async () => {
    const { scene, catalog } = await scene3d();
    expect(scene.display.finishes()).toBe(false);
    const gray = () => {
      const cab = materialOf(scene.meshOf(B36));
      expect(hex(cab)).toBe(GRAY);
      expect(cab.map).toBeNull();
      expect(hex(materialOf(scene.meshOf(EAST_WALL)))).toBe(GRAY);
      for (const skin of skinsOf(scene.meshOf(EAST_WALL))) expect(skin.visible).toBe(false);
      expect(scene.finishShown(EAST_WALL, 'left')).toBe(false);
      expect(scene.finishShown(EAST_WALL, 'right')).toBe(false);
      // A cabinet with no selection loses its colour too, and nothing is counted as textured.
      expect(hex(materialOf(scene.meshOf(SB36)))).toBe(GRAY);
      expect(hex(materialOf(scene.meshOf(TOP)))).toBe(GRAY);
      expect(scene.stats().textured).toBe(0);
    };
    gray();

    scene.display.setFinishes(true);
    expect(scene.display.finishes()).toBe(true);
    const cab = materialOf(scene.meshOf(B36));
    expect(cab.map?.image).toBe(catalog.texture);
    expect(hex(cab)).toBe(WHITE);
    expect(materialOf(scene.meshOf(TOP)).map?.image).toBe(catalog.thumb);
    expect(scene.finishShown(EAST_WALL, 'left')).toBe(true);
    expect(scene.finishShown(EAST_WALL, 'right')).toBe(true);
    const skins = skinsOf(scene.meshOf(EAST_WALL));
    expect(skins).toHaveLength(2);
    for (const skin of skins) {
      expect(skin.visible).toBe(true);
      expect((skin.material as MeshLambertMaterial).map?.image).toBe(catalog.texture);
    }
    // Colours show as they did before the toggle: the generic cabinet in its own colour, the wall in its own.
    expect(hex(materialOf(scene.meshOf(SB36)))).toBe(tokenHex('--ez-amber-tint'));
    expect(hex(materialOf(scene.meshOf(EAST_WALL)))).toBe(tokenHex('--ez-surface'));
    expect(scene.stats().textured).toBe(2);

    scene.display.setFinishes(false);
    gray();
    // And back on: the selections and colours were kept.
    scene.display.setFinishes(true);
    expect(materialOf(scene.meshOf(B36)).map?.image).toBe(catalog.texture);
    expect(hex(materialOf(scene.meshOf(SB36)))).toBe(tokenHex('--ez-amber-tint'));
    scene.dispose();
  });

  it('the toggle tells the display listeners, not when set to what it is', async () => {
    const { scene } = await scene3d();
    let told = 0;
    scene.display.subscribe(() => (told += 1));
    scene.display.setFinishes(false);
    expect(told).toBe(0);
    scene.display.setFinishes(true);
    scene.display.setFinishes(true);
    expect(told).toBe(1);
    scene.dispose();
  });

  it('every new scene (each session) starts with finishes off', async () => {
    const first = await scene3d();
    first.scene.display.setFinishes(true);
    first.scene.dispose();
    const second = await scene3d();
    expect(second.scene.display.finishes()).toBe(false);
    expect(hex(materialOf(second.scene.meshOf(B36)))).toBe(GRAY);
    second.scene.dispose();
  });
});

describe('EZD-3072 the Lines style', () => {
  it('AC-EZD-3072-2: every face is opaque white with depth writing on, edges drawn and depth tested', async () => {
    const { scene } = await scene3d();
    for (const on of [false, true]) {
      scene.display.setFinishes(on);
      scene.display.set('lines');
      const faces = surfacesOf(scene);
      expect(faces.length).toBeGreaterThan(0);
      for (const m of faces) {
        expect(m.visible).toBe(true);
        expect(hex(m)).toBe(WHITE);
        expect(m.map).toBeNull();
        expect(m.transparent).toBe(false);
        expect(m.opacity).toBe(1);
        expect(m.depthWrite).toBe(true);
        expect(m.depthTest).toBe(true);
        // The faces sit a hair behind their own edges, so an edge on a face is not hidden by that face.
        expect(m.polygonOffset).toBe(true);
        expect(m.polygonOffsetFactor).toBeGreaterThan(0);
      }
      // The shower's glass is a face too: opaque white, so it hides what is behind it.
      const glass = meshesOf(scene.meshOf(SHOWER)).map((x) => x.material as MeshLambertMaterial);
      expect(glass.length).toBe(2);
      for (const m of glass) expect([hex(m), m.transparent, m.opacity]).toEqual([WHITE, false, 1]);
      // No selection is drawn in Lines, finishes on or off.
      for (const skin of skinsOf(scene.meshOf(EAST_WALL))) expect(skin.visible).toBe(false);
      expect(scene.finishShown(EAST_WALL, 'left')).toBe(false);
      for (const id of [EAST_WALL, B36]) {
        const host = scene.meshOf(id)!;
        const owners = host instanceof Mesh ? [host] : meshesOf(host);
        for (const mesh of owners) {
          const edges = mesh.children.filter((c): c is LineSegments => c instanceof LineSegments);
          expect(edges.length).toBeGreaterThan(0);
          for (const e of edges) {
            expect(e.visible).toBe(true);
            expect((e.material as Material).depthTest).toBe(true);
          }
        }
      }
      scene.display.set('shaded');
    }
    scene.dispose();
  });

  it('back to Shaded the faces are gray (finishes off) and no longer offset; the edges are hidden', async () => {
    const { scene } = await scene3d();
    scene.display.set('lines');
    scene.display.set('shaded');
    for (const m of surfacesOf(scene)) {
      expect(m.polygonOffset).toBe(false);
      expect(m.visible).toBe(true);
    }
    expect(hex(materialOf(scene.meshOf(B36)))).toBe(GRAY);
    // The glass is see-through again.
    const glass = meshesOf(scene.meshOf(SHOWER))[1]!.material as MeshLambertMaterial;
    expect(glass.transparent).toBe(true);
    expect(glass.opacity).toBeLessThan(1);
    for (const mesh of meshesOf(scene.meshOf(B36)))
      for (const c of mesh.children) if (c instanceof LineSegments) expect(c.visible).toBe(false);
    scene.dispose();
  });
});

describe('EZD-3072 X-ray and Demo stay as built', () => {
  it('AC-EZD-3072-3: X-ray still draws every surface at 30% with edges, finishes off or on', async () => {
    const { scene } = await scene3d();
    scene.display.set('xray');
    for (const on of [false, true]) {
      scene.display.setFinishes(on);
      for (const m of surfacesOf(scene)) {
        expect(m.visible).toBe(true);
        expect(m.transparent).toBe(true);
        expect(m.depthWrite).toBe(false);
        expect(m.polygonOffset).toBe(false);
      }
      expect(materialOf(scene.meshOf(EAST_WALL)).opacity).toBe(0.3);
      const edges = scene.meshOf(EAST_WALL)!.children.filter((c) => c instanceof LineSegments);
      expect(edges).toHaveLength(1);
      expect(edges[0]!.visible).toBe(true);
    }
    expect(hex(materialOf(scene.meshOf(B36)))).toBe(WHITE);
    scene.display.setFinishes(false);
    expect(hex(materialOf(scene.meshOf(B36)))).toBe(GRAY);
    scene.dispose();
  });

  it('AC-EZD-3072-4: a demo wall stays hidden by default, in every style and with finishes on', async () => {
    const made = createWallData({
      start: { x: 200, y: 0 },
      end: { x: 200, y: 90 },
      level: (fixture.objects.find((o) => o.type === 'wall')!.data as { level: string }).level,
      thicknessSide: 'right',
      status: 'demo',
    });
    if (!made.ok) throw new Error('wall');
    const { scene } = await scene3d([
      [DEMO, { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data as never }],
    ]);
    expect(scene.layers.list().find((l) => l.id === 'demo')!.visible).toBe(false);
    const drawn = () => {
      const m = scene.meshOf(DEMO);
      return m !== undefined && m.visible;
    };
    expect(drawn()).toBe(false);
    scene.display.setFinishes(true);
    for (const mode of ['lines', 'xray', 'shaded'] as const) {
      scene.display.set(mode);
      expect(drawn()).toBe(false);
    }
    // Turned on, it is drawn (it is in the model, only hidden).
    scene.layers.set('demo', { visible: true });
    expect(drawn()).toBe(true);
    scene.dispose();
  });
});
