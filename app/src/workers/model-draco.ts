// EZD-1014 (08 Exports "GLB (compressed)"; vault/build/assumptions/EZD-1014.md Settled "Draco": "GLTFExporter writes the
// GLB, then a Draco step adds KHR_draco_mesh_compression in the worker"): the Draco step. It takes the encoder module
// as an argument, so the worker passes the browser's copy (workers/model-export.worker.ts) and a node test passes
// draco3dgltf's own. Kept apart from the worker's message handler so a node test can import it; it sits with the worker because a lazy
// module (lazy/exporters) is reached only by import() from outside its folder.
import { WebIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';

/** The KHR_draco_mesh_compression rewrite of a GLB, with the given Draco encoder module (draco3dgltf's). */
export async function dracoCompress(glb: Uint8Array, encoder: unknown): Promise<Uint8Array> {
  const io = new WebIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({ 'draco3d.encoder': encoder });
  const doc = await io.readBinary(glb);
  doc
    .createExtension(KHRDracoMeshCompression)
    .setRequired(true)
    .setEncoderOptions({ method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER });
  return io.writeBinary(doc);
}
