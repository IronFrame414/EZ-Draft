// EZD-1014 (vault/build/assumptions/EZD-1014.md Settled "Which version and where the files go": paths
// exports/<tenant_id>/<project_id>/model/<model_version_id>/model.glb and model.usdz; "Files over 52,428,800 bytes
// fail"): the paths, the download names and the size check.
import { describe, expect, it, vi } from 'vitest';

const stat = vi.fn();
vi.mock('../storage/objects', async (actual) => ({
  ...(await actual<typeof import('../storage/objects')>()),
  statObject: (_c: unknown, t: { path: string }) => stat(t.path),
}));

import { checkModelFiles, MODEL_FILE_MAX_BYTES, modelExportPaths, modelFileName } from './model-export';

const T = '33333333-3333-4333-8333-333333333333';
const P = '11111111-1111-4111-8111-111111111111';
const V = '44444444-4444-4444-8444-444444444444';

describe('EZD-1014 model export paths and checks', () => {
  it('puts both files under exports/<tenant>/<project>/model/<version>/', () => {
    expect(modelExportPaths(T, P, V.toUpperCase())).toEqual({
      glb: `${T}/${P}/model/${V}/model.glb`,
      usdz: `${T}/${P}/model/${V}/model.usdz`,
    });
  });

  it('names the downloads after the project', () => {
    expect(modelFileName('336 Golfview Rd', 'glb')).toBe('336 Golfview Rd.glb');
    expect(modelFileName('Unit 4/B: "rear"', 'usdz')).toBe('Unit 4 B rear.usdz');
    expect(modelFileName('  ', 'glb')).toBe('model.glb');
  });

  it('takes files of exactly 52,428,800 bytes and refuses one byte more', async () => {
    expect(MODEL_FILE_MAX_BYTES).toBe(52_428_800);
    const paths = modelExportPaths(T, P, V);
    stat.mockImplementation(async () => ({ size: 52_428_800 }));
    expect(await checkModelFiles({} as never, paths)).toBe('ok');
    stat.mockImplementation(async (p: string) => ({ size: p.endsWith('.usdz') ? 52_428_801 : 10 }));
    expect(await checkModelFiles({} as never, paths)).toBe('too_large');
    stat.mockImplementation(async (p: string) => (p.endsWith('.glb') ? null : { size: 10 }));
    expect(await checkModelFiles({} as never, paths)).toBe('missing');
  });
});
