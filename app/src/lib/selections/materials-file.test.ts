// EZD-3133 AC-EZD-3133-1 and -3 (2.5D build spec "Selections and materials": "The browser 3D view and the Blender
// render read the same material data"). Expected entries are counted by hand from the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts) and EZD-3121's count of its surfaces: 5 room slots, 16 boxes x 4,
// 3 counter runs and 4 light bodies are 76 surfaces; the five walls are one demo (left out) and four existing ones,
// none with bands or areas, so each of their two faces is one zone: 8 zones. 84 entries in all.
import fs from 'node:fs';
import path from 'node:path';
import {
  parseModelDocument,
  withMaterialSlot,
  withSlotPlacement,
  type ModelDocument,
  type StoredObject,
} from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { describe, expect, it } from 'vitest';
import type { MaterialSelection, SelectionInput } from './kinds';
import { materialsFile, materialsFileJson, materialsFileKey } from './materials-file';

const COLOR_ID = '11111111-1111-4111-8111-111111111111';
const IMAGE_ID = '22222222-2222-4222-8222-222222222222';
const TILE_ID = '33333333-3333-4333-8333-333333333333';
const SLAB_ID = '44444444-4444-4444-8444-444444444444';
const B1 = 'b1b1b1b1-0000-4000-8000-000000000001';
const B2 = 'b2b2b2b2-0000-4000-8000-000000000002';
const PROJECT = '99999999-9999-4999-8999-999999999999';

function row(id: string, input: SelectionInput): MaterialSelection {
  return {
    ...input,
    id,
    projectId: PROJECT,
    sourceSelectionId: null,
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  } as MaterialSelection;
}

const COLOR = row(COLOR_ID, {
  kind: 'color',
  name: 'Navy fronts',
  data: { brand: 'Sherwin-Williams', code: 'SW 6244', hex: '#2F3D4C', sheen: 'satin' },
});
const IMAGE = row(IMAGE_ID, {
  kind: 'product_image',
  name: 'Floor tile photo',
  data: {
    imagePath: 'company/floor.jpg',
    width: 24,
    height: 24,
    productName: 'Porcelain 24x24',
    link: 'https://supplier.example/item/42',
  },
});
const TILE = row(TILE_ID, {
  kind: 'tile_plank',
  name: 'Subway',
  data: {
    imagePath: 'company/subway.jpg',
    width: 3,
    length: 6,
    pattern: 'offset',
    groutWidth: 0.125,
    groutColor: '#FFFFFF',
  },
});
const SLAB = row(SLAB_ID, {
  kind: 'stone_slab',
  name: 'Quartz',
  data: { imagePath: 'company/slab.jpg', width: 126, height: 63, vein: 'vertical' },
});

function doc(stored: StoredObject[]): ModelDocument {
  const r = parseModelDocument({ objects: stored });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.document;
}

const attrsOf = (o: StoredObject) => (o.data as { attributes: Record<string, unknown> }).attributes;

// The sample kitchen with the color on the first box's fronts and the image on the room's floor.
function kitchen(): { model: ModelDocument; boxId: string; roomId: string } {
  const stored = sampleKitchenModel();
  const box = stored.find((o) => o.type === 'cabinet_box')!;
  const room = stored.find((o) => o.type === 'room')!;
  box.data = withMaterialSlot(box.data as { attributes: object }, 'fronts', COLOR_ID);
  room.data = withMaterialSlot(room.data as { attributes: object }, 'floor', IMAGE_ID);
  return { model: doc(stored), boxId: box.id, roomId: room.id };
}

describe('EZD-3133 AC-EZD-3133-1 materialsFile on the sample kitchen', () => {
  const { model, boxId, roomId } = kitchen();
  const file = materialsFile(model, [COLOR, IMAGE]);

  it('has exactly one entry per surface: 76 surfaces and 8 wall face zones', () => {
    expect(file.entries).toHaveLength(84);
    expect(new Set(file.entries.map(materialsFileKey)).size).toBe(84);
    expect(file.entries.filter((e) => e.zone !== null)).toHaveLength(8);
  });

  it('the cabinet fronts carry the hex value', () => {
    const e = file.entries.find((x) => x.objectId === boxId && x.slot === 'fronts')!;
    expect(e.selectionId).toBe(COLOR_ID);
    expect(e.material).toEqual({ type: 'color', hex: '#2F3D4C', sheen: 'satin' });
  });

  it('the floor carries the image with its real size', () => {
    const e = file.entries.find((x) => x.objectId === roomId && x.slot === 'floor')!;
    expect(e.selectionId).toBe(IMAGE_ID);
    expect(e.material).toEqual({
      type: 'image',
      imagePath: 'company/floor.jpg',
      width: 24,
      height: 24,
    });
  });

  it('every other entry is neutral', () => {
    const others = file.entries.filter(
      (x) =>
        !(x.objectId === boxId && x.slot === 'fronts') &&
        !(x.objectId === roomId && x.slot === 'floor'),
    );
    expect(others).toHaveLength(82);
    for (const e of others) {
      expect(e.material).toBe('neutral');
      expect(e.selectionId).toBeNull();
    }
  });

  it('a wall face with no bands is one zone of the whole face, floor to the wall height', () => {
    const z = file.entries.find((x) => x.zone !== null)!;
    expect(z.slot).toBe('faces.left');
    expect(z.zone).toMatchObject({ face: 'left', kind: 'band', bottom: 0, top: 96 });
  });

  it('a slot naming a selection that is not in the list is neutral', () => {
    const none = materialsFile(model, []);
    expect(none.entries.every((e) => e.material === 'neutral')).toBe(true);
  });
});

describe('EZD-3133 the other selection types and wall zones', () => {
  const stored = sampleKitchenModel();
  const walls = stored.filter(
    (o) => o.type === 'wall' && (o.data as { status: string }).status !== 'demo',
  );
  const east = walls[1]!;
  attrsOf(east).faces = {
    left: [
      { id: B1, top: 48, selectionId: TILE_ID },
      { id: B2, top: null, selectionId: null },
    ],
    right: [],
  };
  const room = stored.find((o) => o.type === 'room')!;
  room.data = withSlotPlacement(
    withMaterialSlot(room.data as { attributes: object }, 'ceiling', SLAB_ID) as {
      attributes: object;
    },
    'ceiling',
    { x: 6, y: -3 },
  );
  const model = doc(stored);
  const file = materialsFile(model, [TILE, SLAB]);

  it('a tile band carries its image, size, pattern and grout; the band above it is neutral', () => {
    const band = file.entries.find((e) => e.objectId === east.id && e.slot === `faces.left.${B1}`)!;
    expect(band.material).toEqual({
      type: 'tile',
      imagePath: 'company/subway.jpg',
      width: 3,
      length: 6,
      pattern: 'offset',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
    });
    expect(band.zone).toMatchObject({ face: 'left', kind: 'band', bottom: 0, top: 48 });
    const above = file.entries.find(
      (e) => e.objectId === east.id && e.slot === `faces.left.${B2}`,
    )!;
    expect(above.material).toBe('neutral');
    expect(above.zone).toMatchObject({ bottom: 48, top: 96 });
  });

  it('a slab carries its image, real size, vein and the slot placement', () => {
    const e = file.entries.find((x) => x.objectId === room.id && x.slot === 'ceiling')!;
    expect(e.material).toEqual({
      type: 'slab',
      imagePath: 'company/slab.jpg',
      width: 126,
      height: 63,
      vein: 'vertical',
      placement: { x: 6, y: -3 },
    });
  });
});

describe('EZD-3133 AC-EZD-3133-3 the file is the same bytes every time and carries no money or supplier', () => {
  it('the same model and selections give a byte-identical file', () => {
    const a = materialsFileJson(materialsFile(kitchen().model, [COLOR, IMAGE]));
    const b = materialsFileJson(materialsFile(kitchen().model, [IMAGE, COLOR]));
    expect(b).toBe(a);
  });

  it('has no cost, price or supplier field, and none of a selection’s name, link, product or brand', () => {
    const file = materialsFile(kitchen().model, [COLOR, IMAGE, TILE, SLAB]);
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === 'object' && v !== null)
        for (const [k, x] of Object.entries(v)) {
          keys.add(k);
          walk(x);
        }
    };
    walk(file);
    for (const k of keys)
      expect(k).not.toMatch(/cost|price|supplier|link|product|brand|name|code/i);
    const text = materialsFileJson(file);
    expect(text).not.toContain('supplier.example');
    expect(text).not.toContain('Sherwin');
    expect(text).not.toContain('Navy fronts');
  });
});

// AC-EZD-3133-4 (CLAUDE.md rule 11: "heavy libraries (... three ...) stay out of first loads"): the source side. The
// builder imports no three, nor does anything it reaches in packages/geometry; only the lazy 3D chunk imports it, and
// the editor loads that chunk only through import() (editor/features/scene-3d.tsx). The gate's bundle check measures
// the built editor route.
describe('EZD-3133 AC-EZD-3133-4 three stays out of the builder and the editor’s first load', () => {
  // A static import or export (type-only ones load nothing), and an import().
  const STATIC = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm;
  const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
  const SRC = path.join(__dirname, '..', '..');
  const GEOMETRY = path.join(SRC, '..', '..', 'packages', 'geometry', 'src');
  const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');
  const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return sources(p);
      return /\.(ts|tsx)$/.test(e.name) &&
        !/\.test\.(ts|tsx)$/.test(e.name) &&
        !/\.d\.ts$/.test(e.name)
        ? [p]
        : [];
    });
  const specs = (f: string, re: RegExp) =>
    [...fs.readFileSync(f, 'utf8').matchAll(re)].map((m) => m[1]!);
  const isThree = (s: string) =>
    s === 'three' || s.startsWith('three/') || s.startsWith('@react-three/');
  const importers = (target: string, re: RegExp) => {
    const want = path.join(SRC, target);
    return sources(SRC)
      .filter((f) =>
        specs(f, re).some((s) => {
          if (!s.startsWith('.')) return false;
          const r = path
            .resolve(path.dirname(f), s)
            .replace(/\.(ts|tsx)$/, '')
            .replace(/\/index$/, '');
          return r === want;
        }),
      )
      .map(rel)
      .sort();
  };

  it('the builder imports only geometry and the selection types, and geometry imports no three', () => {
    const own = specs(path.join(SRC, 'lib/selections/materials-file.ts'), STATIC);
    expect(own.sort()).toEqual(['@ezdraft/geometry', '@ezdraft/geometry/materials']);
    for (const f of sources(GEOMETRY)) expect(specs(f, STATIC).filter(isThree), f).toEqual([]);
  });

  it('only the lazy 3D chunk imports the builder, and the editor reaches that chunk only by import()', () => {
    expect(
      importers('lib/selections/materials-file', STATIC).every((f) =>
        f.startsWith('lazy/scene-3d/'),
      ),
    ).toBe(true);
    expect(importers('lib/selections/materials-file', STATIC)).toContain('lazy/scene-3d/scene.ts');
    expect(
      importers('lazy/scene-3d/selection-materials', STATIC).every((f) =>
        f.startsWith('lazy/scene-3d/'),
      ),
    ).toBe(true);
    for (const target of [
      'lazy/scene-3d',
      'lazy/scene-3d/scene',
      'lazy/scene-3d/selection-materials',
    ])
      expect(
        importers(target, STATIC).filter((f) => !f.startsWith('lazy/scene-3d/')),
        target,
      ).toEqual([]);
    expect(importers('lazy/scene-3d', DYNAMIC)).toContain('editor/features/scene-3d.tsx');
  });
});
