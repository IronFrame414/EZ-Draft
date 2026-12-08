// EZD-1014 (08 Exports "3D for EZ Binder | GLB (compressed)", "iPhone AR | USDZ"; 11 rule 7): the lazy part of the 3D
// model export, loaded on the first press of the Export menu's 3D model entry, so the exporters, gltf-transform and the
// Draco encoder are in no page's first load. `makeModelFiles` builds the model's scene (model-export.ts), writes the
// GLB and has the Draco worker (workers/model-export.worker.ts) compress it, then writes the USDZ.
import type { Objects } from '../../editor/model/patches';
import type { ModelExportJob, ModelExportReply } from '../../workers/model-export.worker';
import { buildExportScene, disposeExportScene, writeGlb, writeUsdz } from './model-export';

export type ModelFiles = { readonly glb: Uint8Array; readonly usdz: Uint8Array };

/** The Draco step in its worker: the compressed GLB; rejects when the worker fails. */
export function compressInWorker(glb: Uint8Array): Promise<Uint8Array> {
  const worker = new Worker(new URL('../../workers/model-export.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<ModelExportReply>) => {
      if (e.data.ok) resolve(e.data.glb);
      else reject(new Error('draco_failed', { cause: new Error(e.data.error) }));
    };
    worker.onerror = (e) => reject(new Error('draco_failed', { cause: new Error(e.message) }));
    const job: ModelExportJob = { glb };
    worker.postMessage(job, [glb.buffer as ArrayBuffer]);
  }).finally(() => worker.terminate());
}

/** Both model files of the objects: the Draco-compressed GLB and the USDZ. */
export async function makeModelFiles(
  objects: Objects,
  compress: (glb: Uint8Array) => Promise<Uint8Array> = compressInWorker,
): Promise<ModelFiles> {
  const scene = await buildExportScene(objects);
  try {
    const usdz = await writeUsdz(scene);
    const glb = await compress(await writeGlb(scene));
    return { glb, usdz };
  } finally {
    disposeExportScene(scene);
  }
}
