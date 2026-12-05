// EZD-2074: the money-scan cases of api/benchmark/runs/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-237 section 4 T24 (vault/plans/EZD-237.md): the benchmark run routes.
  {
    order: 1970,
    file: `${API}benchmark/runs/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/benchmark/runs/route'),
    request: get('/api/benchmark/runs'),
    expectStatus: 200,
    note: 'EZD-237: benchmark runs (no money)',
  },
  {
    order: 1980,
    file: `${API}benchmark/runs/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/benchmark/runs/route'),
    request: sendJson('POST', '/api/benchmark/runs', {
      device: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0 Safari/537.36',
        screen: { width: 1600, height: 1000 },
        devicePixelRatio: 1,
        hardwareConcurrency: 8,
        maxTouchPoints: 0,
      },
      appVersion: 'dev-1730000000',
      results: {
        pan: { frames: 180, meanMs: 6, p95Ms: 12, maxMs: 40, over100: 0 },
        zoom: { frames: 180, meanMs: 6, p95Ms: 12, maxMs: 40, over100: 0 },
        drag: { frames: 180, meanMs: 6, p95Ms: 12, maxMs: 40, over100: 0 },
        memory: null,
      },
    }),
    expectStatus: 201,
    note: 'EZD-237: benchmark runs (no money)',
  },
];
