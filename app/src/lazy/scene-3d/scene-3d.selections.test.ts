// EZD-3133 AC-EZD-3133-2 and -3 (2.5D build spec "Selections and materials": "The browser 3D view and the Blender
// render read the same material data"; "Selections and colors show only when the user turns on finishes", EZD-3072).
// One room 120" x 96" with one 120" wall 96" high on its south side. The wall's left face is one band of the whole
// face (120" x 96") holding a 24" x 24" product image, so the image repeats 120 / 24 = 5 across and 96 / 24 = 4 up
// (spec "Image at true size on the surface"); its right face is a color band to 48" and an empty band above. The room's
// floor holds the same image: its 120" x 96" box repeats it 5 x 4 too. The selections are a stub (rule 5). The neutral
// gray is EZD-3072's --ez-border (#dfe2e6); the wall's own standard material is --ez-surface.
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes } from '@ezdraft/geometry';
import {
  Color,
  Mesh,
  RepeatWrapping,
  SRGBColorSpace,
  type MeshLambertMaterial,
  type Object3D,
} from 'three';
import { describe, expect, it } from 'vitest';
import { tokenRgb } from '../../editor/plan/color';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection } from '../../lib/selections/kinds';
import { createScene3d } from './scene';
import type { PictureMaterial, SelectionSource, SelectionTexture } from './selection-materials';

const LEVEL = 'f0000000-0000-4000-8000-000000000001';
const WALL = 'a0000000-0000-4000-8000-000000000002';
const ROOM = 'a0000000-0000-4000-8000-000000000003';
const BAND_ALL = 'b0000000-0000-4000-8000-000000000001';
const BAND_LOW = 'b0000000-0000-4000-8000-000000000002';
const BAND_HIGH = 'b0000000-0000-4000-8000-000000000003';
const IMAGE_ID = '22222222-2222-4222-8222-222222222222';
const COLOR_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT = '99999999-9999-4999-8999-999999999999';
const GRAY = 'dfe2e6';

const row = (
  id: string,
  rest: Pick<MaterialSelection, 'kind' | 'name' | 'data'>,
): MaterialSelection =>
  ({
    ...rest,
    id,
    projectId: PROJECT,
    sourceSelectionId: null,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  }) as MaterialSelection;

const ROWS: MaterialSelection[] = [
  row(IMAGE_ID, {
    kind: 'product_image',
    name: 'Tile photo',
    data: { imagePath: 'company/photo.jpg', width: 24, height: 24, productName: null, link: null },
  }),
  row(COLOR_ID, {
    kind: 'color',
    name: 'Navy',
    data: { brand: null, code: null, hex: '#2F3D4C', sheen: 'eggshell' },
  }),
];

// `catalog`: the wall's left face and the room's floor also carry an old catalog finish (EZD-1007), and `emptyFloor`
// leaves the floor's slot empty.
function model(o: { catalog?: boolean; emptyFloor?: boolean } = {}): Map<string, ObjectValue> {
  const wall = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
    status: 'new',
  });
  if (!wall.ok) throw new Error('wall');
  const wallData = {
    ...wall.data,
    attributes: {
      ...wall.data.attributes,
      height: 96,
      ...(o.catalog === true ? { finishItemId: { left: CAT, right: null } } : {}),
      faces: {
        left: [{ id: BAND_ALL, top: null, selectionId: IMAGE_ID }],
        right: [
          { id: BAND_LOW, top: 48, selectionId: COLOR_ID },
          { id: BAND_HIGH, top: null, selectionId: null },
        ],
      },
    },
  };
  const room = {
    geometry: {
      boundary: [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 96 },
        { x: 0, y: 96 },
      ],
    },
    status: 'new',
    level: LEVEL,
    attributes: {
      ...newRoomAttributes('Kitchen'),
      ...(o.catalog === true ? { floorFinishItemId: CAT } : {}),
      materials: o.emptyFloor === true ? {} : { floor: { selectionId: IMAGE_ID } },
    },
    closureOverride: null,
  };
  const v = (type: string, data: unknown) =>
    ({ type, schemaVersion: CURRENT_SCHEMA_VERSION, data }) as unknown as ObjectValue;
  return new Map([
    [LEVEL, v('floor', { name: 'Floor 1', order: 1 })],
    [WALL, v('wall', wallData)],
    [ROOM, v('room', room)],
  ]);
}

const IMAGE = { name: 'photo', width: 512, height: 512 };

function stub(fail = false) {
  const asked: { selectionId: string; material: PictureMaterial }[] = [];
  const source: SelectionSource = {
    read: () => Promise.resolve(ROWS),
    texture: (selectionId, material): Promise<SelectionTexture | null> => {
      asked.push({ selectionId, material });
      if (fail) return Promise.reject(new Error('selection_image'));
      return Promise.resolve(
        material.type === 'image'
          ? { image: IMAGE, width: material.width, height: material.height, rotation: 0 }
          : null,
      );
    },
  };
  return { source, asked };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const CAT = 'c0000000-0000-4000-8000-000000000001';
const CATALOG_IMAGE = { name: 'catalog', width: 256, height: 256 };

async function scene3d(fail = false, o: Parameters<typeof model>[0] = {}) {
  const s = stub(fail);
  const scene = createScene3d({
    store: createModelStore({ objects: model(o) }),
    selections: s.source,
    // A catalog that does have a texture for the old finish (rule 5 stub).
    finishes: (id) => Promise.resolve(id === CAT ? { image: CATALOG_IMAGE, height: null } : null),
  });
  scene.display.setFinishes(true);
  // The rows, then the pictures, are in.
  await settle();
  await settle();
  await settle();
  return { scene, ...s };
}

// The room's floor mesh (its ceiling has the same name, 96" up).
const floorMesh = (scene: { object: Object3D }) =>
  scene.object.children.find((c): c is Mesh => {
    if (!(c instanceof Mesh) || c.name !== ROOM) return false;
    c.geometry.computeBoundingBox();
    return c.geometry.boundingBox!.max.z === 0;
  })!;
const skins = (o: Object3D | undefined) =>
  (o?.children ?? []).filter((c): c is Mesh => c instanceof Mesh && c.userData.zone !== undefined);
const skinOf = (o: Object3D | undefined, slot: string) =>
  skins(o).find((c) => c.userData.zone === slot);
const mat = (m: Mesh) => m.material as MeshLambertMaterial;
const hex = (m: MeshLambertMaterial) => m.color.getHexString();
const tokenHex = (name: `--ez-${string}`) => {
  const { r, g, b } = tokenRgb(name);
  return new Color().setRGB(r, g, b, SRGBColorSpace).getHexString();
};
const uvRange = (m: Mesh) => {
  const a = m.geometry.getAttribute('uv').array as ArrayLike<number>;
  const u: number[] = [];
  const v: number[] = [];
  for (let i = 0; i < a.length; i += 2) {
    u.push(a[i]!);
    v.push(a[i + 1]!);
  }
  return { u: [Math.min(...u), Math.max(...u)], v: [Math.min(...v), Math.max(...v)] };
};

describe('EZD-3133 AC-EZD-3133-2 the 3D draws its materials from the materials file', () => {
  it('a 120" x 96" zone with a 24" x 24" image repeats it 5 x 4', async () => {
    const { scene, asked } = await scene3d();
    const skin = skinOf(scene.meshOf(WALL), `faces.left.${BAND_ALL}`)!;
    expect(skin).toBeDefined();
    expect(skin.visible).toBe(true);
    const map = mat(skin).map!;
    expect(map.image).toBe(IMAGE);
    expect(map.repeat.x).toBe(5);
    expect(map.repeat.y).toBe(4);
    expect(map.wrapS).toBe(RepeatWrapping);
    expect(map.wrapT).toBe(RepeatWrapping);
    // The texture coordinates span the zone once, so the repeat is the number of copies.
    expect(uvRange(skin)).toEqual({ u: [0, 1], v: [0, 1] });
    expect(asked[0]).toEqual({
      selectionId: IMAGE_ID,
      material: { type: 'image', imagePath: 'company/photo.jpg', width: 24, height: 24 },
    });
    scene.dispose();
  });

  it('the floor holding the same image over its 120" x 96" box repeats it 5 x 4', async () => {
    const { scene } = await scene3d();
    const floor = floorMesh(scene);
    expect(floor).toBeDefined();
    expect(mat(floor).map!.repeat.x).toBe(5);
    expect(mat(floor).map!.repeat.y).toBe(4);
    scene.dispose();
  });

  it('a color zone is a flat material of its hex value, from the floor to its top', async () => {
    const { scene } = await scene3d();
    const skin = skinOf(scene.meshOf(WALL), `faces.right.${BAND_LOW}`)!;
    expect(hex(mat(skin))).toBe('2f3d4c');
    expect(mat(skin).map).toBeNull();
    skin.geometry.computeBoundingBox();
    expect(skin.geometry.boundingBox!.min.z).toBeCloseTo(0, 9);
    expect(skin.geometry.boundingBox!.max.z).toBeCloseTo(48, 9);
    scene.dispose();
  });

  it('an empty zone has no skin: it is the wall in its standard neutral material', async () => {
    const { scene } = await scene3d();
    const wall = scene.meshOf(WALL) as Mesh;
    expect(skinOf(wall, `faces.right.${BAND_HIGH}`)).toBeUndefined();
    expect(skins(wall)).toHaveLength(2);
    expect(hex(mat(wall))).toBe(tokenHex('--ez-surface'));
    expect(mat(wall).map).toBeNull();
    scene.dispose();
  });

  it('with finishes off every surface is neutral: the skins hidden and every material gray with no texture', async () => {
    const { scene } = await scene3d();
    scene.display.setFinishes(false);
    const wall = scene.meshOf(WALL) as Mesh;
    for (const s of skins(wall)) {
      expect(s.visible).toBe(false);
      expect(hex(mat(s))).toBe(GRAY);
      expect(mat(s).map).toBeNull();
    }
    expect(hex(mat(wall))).toBe(GRAY);
    scene.object.traverse((n) => {
      if (n instanceof Mesh && n.visible && n.geometry.getAttribute('position').count > 0) {
        expect(hex(mat(n))).toBe(GRAY);
        expect(mat(n).map).toBeNull();
      }
    });
    scene.dispose();
  });

  it('with finishes never turned on, the selections are not read', () => {
    const s = stub();
    let reads = 0;
    const scene = createScene3d({
      store: createModelStore({ objects: model() }),
      selections: { ...s.source, read: () => ((reads += 1), s.source.read()) },
    });
    expect(reads).toBe(0);
    expect(skins(scene.meshOf(WALL))).toHaveLength(0);
    scene.dispose();
  });
});

describe('EZD-3133 AC-EZD-3133-3 a picture that fails to load', () => {
  it('leaves that surface neutral with no error; the color still shows', async () => {
    const { scene, asked } = await scene3d(true);
    expect(asked.length).toBeGreaterThan(0);
    const wall = scene.meshOf(WALL) as Mesh;
    expect(skinOf(wall, `faces.left.${BAND_ALL}`)).toBeUndefined();
    expect(hex(mat(skinOf(wall, `faces.right.${BAND_LOW}`)!))).toBe('2f3d4c');
    // The floor keeps the standard floor material, untextured.
    const floor = floorMesh(scene);
    expect(mat(floor).map).toBeNull();
    scene.dispose();
  });
});

describe('EZD-3133 a surface holding a selection never shows the old catalog finish', () => {
  it('a floor with an old finish and an image whose picture fails is neutral, untextured', async () => {
    const { scene } = await scene3d(true, { catalog: true });
    const floor = floorMesh(scene);
    expect(mat(floor).map).toBeNull();
    scene.dispose();
  });

  it('a wall face with an old finish and a failing image zone has no old finish skin', async () => {
    const { scene } = await scene3d(true, { catalog: true });
    const wall = scene.meshOf(WALL) as Mesh;
    const left = wall.children.filter((c) => c instanceof Mesh && c.userData.face === 'left');
    expect(left).toHaveLength(0);
    expect(scene.finishShown(WALL, 'left')).toBe(false);
    scene.dispose();
  });

  it('an empty slot keeps the old catalog finish (audit decision row 2, assumptions EZD-3133)', async () => {
    const { scene } = await scene3d(false, { catalog: true, emptyFloor: true });
    const floor = floorMesh(scene);
    expect(mat(floor).map?.image).toBe(CATALOG_IMAGE);
    scene.dispose();
  });
});
