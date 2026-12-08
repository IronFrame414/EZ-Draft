// EZD-1014 (AC-EZD-1014-1 "The GLB passes glTF validation ..."; vault/build/assumptions/EZD-1014.md Settled "AC-EZD-1014-1
// tools": Khronos gltf-validator, zero errors; "Draco"; "Units, axes and what is exported": metres, Y up, plan x → X,
// plan y → −Z, height → Y, inches × 0.0254, "a 120" wall spans 3.048 m in the GLB accessor bounds"; Proposed model
// only). Expected numbers are worked by hand: a default wall (4.5" thick, 96" high) 120" long is 120 × 0.0254 =
// 3.048 m along X and 96 × 0.0254 = 2.4384 m up Y.
import { createEncoderModule } from 'draco3dgltf';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { dracoCompress } from '../../workers/model-draco';
import { buildExportScene, disposeExportScene, writeGlb } from './model-export';
import { installFileReader, modelFixture, WALL_DEMO, WALL_EXISTING, WALL_NEW } from './model-export.fixture';

installFileReader();

// The Khronos validator ships no types; the two calls used here.
type ValidationReport = { issues: { numErrors: number; messages: { severity: number; code: string; message: string }[] } };
const validator = createRequire(import.meta.url)('gltf-validator') as {
  validateBytes(data: Uint8Array, options?: { externalResourceFunction?: (uri: string) => Promise<Uint8Array> }): Promise<ValidationReport>;
};

type GltfJson = {
  asset: { version: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  meshes: { name?: string; primitives: { attributes: { POSITION: number }; extensions?: Record<string, unknown> }[] }[];
  nodes: { name?: string; mesh?: number }[];
  accessors: { min?: number[]; max?: number[] }[];
};

// The JSON chunk of a GLB (header 12 bytes, then chunk length, chunk type 'JSON', data).
function glbJson(glb: Uint8Array): GltfJson {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
  expect(view.getUint32(4, true)).toBe(2);
  const length = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a); // 'JSON'
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as GltfJson;
}

function positionBounds(json: GltfJson): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes)
    for (const p of mesh.primitives) {
      const a = json.accessors[p.attributes.POSITION]!;
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i]!, a.min![i]!);
        max[i] = Math.max(max[i]!, a.max![i]!);
      }
    }
  return { min, max };
}

async function exportGlb(): Promise<Uint8Array> {
  const scene = await buildExportScene(modelFixture());
  try {
    const raw = await writeGlb(scene);
    return await dracoCompress(raw, await createEncoderModule({}));
  } finally {
    disposeExportScene(scene);
  }
}

describe('EZD-1014 GLB export', () => {
  it('AC-EZD-1014-1: the Draco-compressed GLB passes the Khronos glTF validator with zero errors', async () => {
    const glb = await exportGlb();
    const report = await validator.validateBytes(glb, {
      externalResourceFunction: () => Promise.reject(new Error('no external resources')),
    });
    expect(report.issues.messages.filter((m) => m.severity === 0)).toEqual([]);
    expect(report.issues.numErrors).toBe(0);
  });

  it('is compressed with KHR_draco_mesh_compression on every primitive', async () => {
    const json = glbJson(await exportGlb());
    expect(json.asset.version).toBe('2.0');
    expect(json.extensionsUsed).toContain('KHR_draco_mesh_compression');
    expect(json.extensionsRequired).toContain('KHR_draco_mesh_compression');
    const primitives = json.meshes.flatMap((m) => m.primitives);
    expect(primitives.length).toBeGreaterThan(0);
    for (const p of primitives) expect(p.extensions?.KHR_draco_mesh_compression).toBeDefined();
  });

  it('a 120" wall spans 3.048 m along X and 96" stands 2.4384 m up Y (metres, Y up)', async () => {
    const { min, max } = positionBounds(glbJson(await exportGlb()));
    // The existing wall runs x 0..120"; the new one x 0..120" too, 60" further along plan y (−Z).
    expect(min[0]).toBeCloseTo(0, 4);
    expect(max[0]).toBeCloseTo(3.048, 4);
    expect(min[1]).toBeCloseTo(0, 4);
    expect(max[1]).toBeCloseTo(2.4384, 4);
    // Plan y → −Z: both walls lie at plan y 0..64.5" (60" apart plus a 4.5" thickness), so Z is −1.6383..0.
    expect(min[2]).toBeCloseTo(-1.6383, 4);
    expect(max[2]).toBeCloseTo(0, 4);
  });

  it('holds the Proposed model only: Existing and New walls, no Demo wall', async () => {
    const json = glbJson(await exportGlb());
    const names = json.nodes.map((n) => n.name);
    expect(names).toContain(WALL_EXISTING);
    expect(names).toContain(WALL_NEW);
    expect(names).not.toContain(WALL_DEMO);
  });
});
