// EZD-3072 (vault/build/assumptions/EZD-3072.md "Other users of the 3D scene"): the 3D view now starts with finishes
// off (every surface the neutral gray, --ez-border #dfe2e6), but the model files keep the objects' own colours. The
// fixture's walls are drawn in the wall colour, --ez-surface (#fff).
import { Mesh, type MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { buildExportScene, disposeExportScene } from './model-export';
import { modelFixture } from './model-export.fixture';

describe('EZD-3072 model export colours', () => {
  it('the exported walls are in the wall colour, not the finishes-off gray', async () => {
    const scene = await buildExportScene(modelFixture());
    const colours = new Set<string>();
    scene.traverse((n) => {
      if (n instanceof Mesh) colours.add((n.material as MeshStandardMaterial).color.getHexString());
    });
    expect(colours.size).toBeGreaterThan(0);
    expect(colours.has('dfe2e6')).toBe(false);
    expect([...colours]).toEqual(['ffffff']);
    disposeExportScene(scene);
  });
});
