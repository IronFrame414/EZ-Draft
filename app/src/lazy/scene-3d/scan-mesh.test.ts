// EZD-1005 (S07 "Scan mesh layer"; assumptions EZD-1005 Settled "Scan mesh row": EZD-303's underlay object, opacity
// 0.35, never picked). Expected values from fixtures/synthetic/room-12x10-sloped.glb.expected.json (`triangleCount`
// 22; interior 144" x 120"; the high east wall 144"), never from a run. The download is a stub fetch.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BufferGeometry, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { loadScanMesh } from './scan-mesh';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const GLB = path.join(repo, 'fixtures/synthetic/room-12x10-sloped.glb');
const URL_ = 'https://storage.test/sources/scan.glb?token=t';

describe('EZD-1005 scan mesh row reads the project scan', () => {
  it('downloads the signed link once and gives the underlay: shown, see-through at 0.35, never picked', async () => {
    const bytes = readFileSync(GLB);
    const fetchImpl = vi.fn(async () => new Response(bytes, { status: 200 }));
    const mesh = (await loadScanMesh(URL_, fetchImpl as unknown as typeof fetch)) as Mesh;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(URL_);
    expect(mesh.visible).toBe(true);
    const m = mesh.material as MeshBasicMaterial;
    expect(m.transparent).toBe(true);
    expect(m.opacity).toBe(0.35);
    expect(mesh.raycast.toString()).not.toContain('intersect');
    const g = mesh.geometry as BufferGeometry;
    expect(g.getAttribute('position').count).toBe(22 * 3);
    const b = g.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(144, 0);
    expect(b.max.y - b.min.y).toBeCloseTo(120, 0);
    expect(b.max.z - b.min.z).toBeCloseTo(144, 0);
  });

  it('a refused download is an error (the row goes back off)', async () => {
    const fetchImpl = vi.fn(async () => new Response('no', { status: 403 }));
    await expect(loadScanMesh(URL_, fetchImpl as unknown as typeof fetch)).rejects.toThrow(
      'mesh download failed: 403',
    );
  });
});
