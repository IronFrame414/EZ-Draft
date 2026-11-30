// EZD-901b (AC-EZD-901b-3): the benchmark page's reference files route and the files answer it builds. The 150,000-
// entity conversion itself is EZD-901a's (benchmark-reference.db.test.ts); here the answer's shape is checked on the
// fixture architect DXF, whose model-space layers are listed in its expected JSON.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertReferenceDxf } from '../../../../../server/jobs/reference-dxf/convert';
import {
  BENCHMARK_REFERENCE_PATH,
  benchmarkFiles,
} from '../../../../../server/references/benchmark-files';
import { GET } from './route';

const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
  '..',
);
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const expected = JSON.parse(readFileSync(`${FIXTURE}.expected.json`, 'utf8')) as {
  entitiesByLayerAndSpace: Record<string, { model: number }>;
};

const call = (file: string) =>
  GET(new Request(`http://localhost${BENCHMARK_REFERENCE_PATH}/${file}`), {
    params: Promise.resolve({ file }),
  });

describe('EZD-901b benchmark reference route', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('EZD-901b a name that is no file is 404 before any conversion; production is 404', async () => {
    vi.stubEnv('VERCEL_ENV', '');
    expect((await call('manifest.json')).status).toBe(404);
    expect((await call('..%2Fsecret')).status).toBe(404);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await call('files.json')).status).toBe(404);
  });

  it('EZD-901b the files answer lists each layer with a link to its model-space file on this route', async () => {
    const c = await convertReferenceDxf(new Uint8Array(readFileSync(FIXTURE)));
    const files = benchmarkFiles(c);
    expect(files.id).toBe('benchmark');
    expect(files.units).toEqual({ name: 'inches', inchesPerUnit: 1 });
    const linked = files.layers.filter((l) => l.url !== null);
    const model = Object.entries(expected.entitiesByLayerAndSpace)
      .filter(([, s]) => s.model > 0)
      .map(([n]) => n);
    expect(linked.map((l) => l.name).sort()).toEqual(model.sort());
    for (const l of linked) {
      expect(l.url).toBe(`${BENCHMARK_REFERENCE_PATH}/${l.file}`);
      expect(c.files.has(l.file!)).toBe(true);
    }
  });
});
