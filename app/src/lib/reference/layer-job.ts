// EZD-901b (11 rules 3, 5; vault/build/assumptions/EZD-901b.md Settled "Loading and the worker"): the reference
// layer job the pooled reference worker runs. It reads one layer file (device cache first, else the signed link,
// then stored), decodes it and builds the drawable arrays, and hands the arrays over to the page (transfer).
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { readLayerFile } from './reference-cache';
import { layerGeometry, type ReferenceLayerGeometry } from './layer-geometry';

export const REFERENCE_LAYER_JOB = 'reference-layer';

export type ReferenceLayerInput = { url: string; key: string };

function inputOf(v: unknown): ReferenceLayerInput {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Partial<ReferenceLayerInput>;
  if (typeof o.url !== 'string' || typeof o.key !== 'string')
    throw new Error('reference.layer_input');
  return { url: o.url, key: o.key };
}

export async function runReferenceLayer(
  input: unknown,
  read: typeof readLayerFile = readLayerFile,
): Promise<{ output: ReferenceLayerGeometry; transfer: ArrayBuffer[] }> {
  const { url, key } = inputOf(input);
  const bytes = await read({ url, key });
  const geometry = layerGeometry(decodeLayerBuffer(new Uint8Array(bytes)));
  const transfer = [geometry.lines, geometry.fills, geometry.textPositions, geometry.textUvs].map(
    (a) => a.buffer as ArrayBuffer,
  );
  return { output: geometry, transfer: [...new Set(transfer)] };
}
