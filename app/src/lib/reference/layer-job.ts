// EZD-901b (11 rules 3, 5; vault/build/assumptions/EZD-901b.md Settled "Loading and the worker"): the reference
// layer job the pooled reference worker runs. It reads one layer file (device cache first, else the signed link,
// then stored), decodes it and builds the drawable arrays, and hands the arrays over to the page (transfer).
import { decodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { readLayerFile } from './reference-cache';
import { layerGeometry, type ReferenceLayerGeometry } from './layer-geometry';

export const REFERENCE_LAYER_JOB = 'reference-layer';

// EZD-905: `space` is the space the file draws (0 model space; a layout's own and view files carry its number).
export type ReferenceLayerInput = { url: string; key: string; space?: number };

function inputOf(v: unknown): ReferenceLayerInput {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Partial<ReferenceLayerInput>;
  if (typeof o.url !== 'string' || typeof o.key !== 'string')
    throw new Error('reference.layer_input');
  const space = o.space === undefined ? 0 : o.space;
  if (!Number.isInteger(space) || space < 0) throw new Error('reference.layer_input');
  return { url: o.url, key: o.key, space };
}

export async function runReferenceLayer(
  input: unknown,
  read: typeof readLayerFile = readLayerFile,
): Promise<{ output: ReferenceLayerGeometry; transfer: ArrayBuffer[] }> {
  const { url, key, space } = inputOf(input);
  const bytes = await read({ url, key });
  const geometry = layerGeometry(decodeLayerBuffer(new Uint8Array(bytes)), space);
  // EZD-902: the snap index's arrays go over too (its `lines` is the drawing's own).
  const { snap } = geometry;
  const transfer = [
    geometry.lines,
    geometry.fills,
    geometry.textPositions,
    geometry.textUvs,
    ...(snap === undefined
      ? []
      : [
          snap.straight,
          snap.segmentGrid.cells,
          snap.segmentGrid.items,
          snap.points,
          snap.pointCells,
          // EZD-907: each segment's entity and the entity types (Pick on a reference entity).
          ...(snap.segmentEntity === undefined ? [] : [snap.segmentEntity]),
          ...(snap.entityTypes === undefined ? [] : [snap.entityTypes]),
        ]),
  ].map((a) => a.buffer as ArrayBuffer);
  return { output: geometry, transfer: [...new Set(transfer)] };
}
