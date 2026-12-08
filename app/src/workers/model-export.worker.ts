// EZD-1014 (vault/build/assumptions/EZD-1014.md Settled "Draco": "a Draco step adds KHR_draco_mesh_compression in the
// worker"; 11 rule 3): the one-shot Draco worker. One request `{ glb }` (the GLB GLTFExporter wrote), one reply: the
// compressed GLB (its bytes transferred) or { ok: false, error } (the failure's message). The encoder is draco3dgltf's; its wasm is served from
// /draco/draco_encoder.wasm (app/public/draco, a copy of the package's own file, checked by model-export.test.ts), never
// from an online default.
import { createEncoderModule } from 'draco3dgltf';
import { dracoCompress } from './model-draco';

export type ModelExportJob = { glb: Uint8Array };
export type ModelExportReply = { ok: true; glb: Uint8Array } | { ok: false; error: string };

/** Where the browser reads the encoder's wasm (app/public/draco/). */
export const DRACO_ENCODER_WASM_URL = '/draco/draco_encoder.wasm';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ModelExportJob>) => void) | null;
  postMessage(m: ModelExportReply, transfer?: Transferable[]): void;
};

async function compress(job: ModelExportJob): Promise<ModelExportReply> {
  const encoder = await createEncoderModule({ locateFile: () => DRACO_ENCODER_WASM_URL });
  return { ok: true, glb: await dracoCompress(job.glb, encoder) };
}

scope.onmessage = (event) => {
  void compress(event.data)
    .catch((e: unknown): ModelExportReply => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
    .then((reply) => scope.postMessage(reply, reply.ok ? [reply.glb.buffer as ArrayBuffer] : []));
};
