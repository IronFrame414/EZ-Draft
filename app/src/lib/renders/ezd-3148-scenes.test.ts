// EZD-3148 AC-EZD-3148-2 (2.5D build spec "Render worker": "Upgrades are tested on a fixed set of scenes first"): each
// committed scene folder in worker/scenes is a bundle as EZD-3137 and EZD-3138 make it:
// - scene.json passes the server's schema (scene-schema.ts, AC-EZD-3138-3);
// - model.glb passes the Khronos validator, and its mesh names are exactly the keys of materials.json, one per surface
//   (AC-EZD-3137-1);
// - materials.json is version 1 and every image it names is in the folder under images/ (JOB_FILES.images).
// The ticket asks for one neutral scene, one with a color, product image, tile and slab, and one Preview scene; Preview
// is "low samples, small size" and Final "1920 wide or larger" (spec "Image rules").
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { materialsFileKey, type MaterialsFile } from '../selections/materials-file';
import { sceneFileSchema, sceneFileValid } from './scene-schema';

const validator = createRequire(import.meta.url)('gltf-validator') as {
  validateBytes(data: Uint8Array): Promise<{ issues: { numErrors: number } }>;
};

const SCENES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../worker/scenes');
const SCENES = ['1-neutral', '2-materials', '3-preview'];

function glbMeshNames(glb: Uint8Array): string[] {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
  expect(view.getUint32(4, true)).toBe(2);
  const length = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a); // 'JSON'
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as {
    meshes: { name?: string }[];
  };
  return json.meshes.map((m) => m.name ?? '');
}

const read = (scene: string, file: string) => new Uint8Array(readFileSync(path.join(SCENES_DIR, scene, file)));
const materialsOf = (scene: string) =>
  JSON.parse(new TextDecoder().decode(read(scene, 'materials.json'))) as MaterialsFile;
const sceneOf = (scene: string) => sceneFileSchema.parse(JSON.parse(new TextDecoder().decode(read(scene, 'scene.json'))));
const kinds = (scene: string): Set<string> =>
  new Set<string>(materialsOf(scene).entries.map((e) => (e.material === 'neutral' ? 'neutral' : e.material.type)));

describe('EZD-3148 AC-EZD-3148-2 the fixed scenes are bundles', () => {
  it('worker/scenes holds exactly the three scene folders', () => {
    const folders = readdirSync(SCENES_DIR).filter(
      (n) => statSync(path.join(SCENES_DIR, n)).isDirectory() && existsSync(path.join(SCENES_DIR, n, 'scene.json')),
    );
    expect(folders.sort()).toEqual(SCENES);
  });

  describe.each(SCENES)('%s', (scene) => {
    it('scene.json passes the bundle schema of EZD-3138', () => {
      expect(sceneFileValid(read(scene, 'scene.json'))).toBe(true);
    });

    it('model.glb passes the Khronos validator with no errors', async () => {
      const report = await validator.validateBytes(read(scene, 'model.glb'));
      expect(report.issues.numErrors).toBe(0);
    });

    it('the glTF mesh names are exactly the keys of materials.json, one per surface', () => {
      const file = materialsOf(scene);
      expect(file.version).toBe(1);
      const keys = file.entries.map(materialsFileKey);
      expect(new Set(keys).size).toBe(keys.length);
      expect(glbMeshNames(read(scene, 'model.glb')).sort()).toEqual([...keys].sort());
    });

    it('every image materials.json names is in the folder', () => {
      for (const e of materialsOf(scene).entries) {
        if (e.material === 'neutral' || e.material.type === 'color') continue;
        expect(existsSync(path.join(SCENES_DIR, scene, 'images', e.material.imagePath))).toBe(true);
      }
    });
  });

  it('the neutral scene draws every surface neutral', () => {
    expect([...kinds('1-neutral')]).toEqual(['neutral']);
  });

  it('the materials scene has a color, a product image, a tile and a slab', () => {
    for (const k of ['color', 'image', 'tile', 'slab']) expect(kinds('2-materials').has(k)).toBe(true);
  });

  it('the two Final scenes are 1920 wide and the Preview scene is smaller', () => {
    expect(sceneOf('1-neutral').output.width).toBe(1920);
    expect(sceneOf('2-materials').output.width).toBe(1920);
    const preview = sceneOf('3-preview').output;
    const final = sceneOf('2-materials').output;
    expect(preview.width).toBeLessThan(final.width);
    expect(preview.height).toBeLessThan(final.height);
  });
});
