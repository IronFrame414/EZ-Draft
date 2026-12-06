// EZD-1005 (S07 Controls "Scan mesh layer (not in mockup) | Show/hide Polycam GLB mesh as reference | Row shown only
// when a mesh exists"; Decisions 5; assumptions EZD-1005 Settled "Scan mesh row"): reads the project's newest Polycam
// GLB (the link the editor page signed, server/imports/project-mesh.ts) into EZD-303's underlay object, see-through
// and never picked. The GLB reader and the underlay are downloaded with the first turn on of the row only, so they
// stay out of the scene's chunk.
import type { Object3D } from 'three';

export async function loadScanMesh(url: string, fetchImpl: typeof fetch = fetch): Promise<Object3D> {
  const [glb, underlay, res] = await Promise.all([
    import('../../lib/imports/polycam-glb/read-glb'),
    import('../mesh-underlay'),
    fetchImpl(url),
  ]);
  if (!res.ok) throw new Error(`mesh download failed: ${res.status}`);
  const mesh = underlay.createMeshUnderlay(glb.readGlb(new Uint8Array(await res.arrayBuffer())));
  mesh.name = 'scene-3d-scan';
  mesh.visible = true;
  return mesh;
}
