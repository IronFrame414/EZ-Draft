// EZD-901b (AC-EZD-901b-3; 11 Budgets "Measured on the benchmark project: ... a 150,000-entity reference DXF"): the
// benchmark page's reference with no database. EZD-901a's 150,000-entity benchmark DXF is converted by the reference
// job's own conversion once per server process and answered as the files route answers (reference-read.ts
// ReferenceFiles), with links to the dev route that serves its layer files.
import { convertReferenceDxf, type ConvertedReference } from '../jobs/reference-dxf/convert';
import { generateBenchmarkDxf } from './benchmark-dxf';
import { spaceChoices, type ReferenceFiles } from './reference-read';

export const BENCHMARK_REFERENCE_ID = 'benchmark';
export const BENCHMARK_REFERENCE_PATH = '/dev/benchmark-plan/reference';
export const BENCHMARK_FILES_NAME = 'files.json';
export const LAYER_FILE_NAME = /^layer-\d{1,6}-\d{1,4}\.bin$/;

let converted: Promise<ConvertedReference> | null = null;

export function benchmarkReference(): Promise<ConvertedReference> {
  converted ??= convertReferenceDxf(new TextEncoder().encode(generateBenchmarkDxf())).catch(
    (e: unknown) => {
      converted = null;
      throw e;
    },
  );
  return converted;
}

export function benchmarkFiles(c: ConvertedReference): Omit<ReferenceFiles, 'id'> & { id: string } {
  const m = c.manifest;
  return {
    id: BENCHMARK_REFERENCE_ID,
    units: { name: m.units.name, inchesPerUnit: m.units.inchesPerUnit },
    // EZD-905: model space only; the selector lists the layouts the file has.
    space: 0,
    spaces: spaceChoices(m),
    origin: { x: m.spaces[0]?.origin.x ?? 0, y: m.spaces[0]?.origin.y ?? 0 },
    layers: m.layers.map((l) => {
      const file = l.files.find((f) => f.space === 0)?.file ?? null;
      return {
        name: l.name,
        color: l.color,
        visible: l.visible,
        count: l.entityCount,
        file,
        url: file === null ? null : `${BENCHMARK_REFERENCE_PATH}/${file}`,
        viewFile: null,
        viewUrl: null,
      };
    }),
  };
}
