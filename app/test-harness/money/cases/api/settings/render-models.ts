// EZD-2074: the money-scan cases of api/settings/render-models/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1340,
    file: `${API}settings/render-models/route.ts`,
    method: 'GET',
    load: () => import('../../../../../src/app/api/settings/render-models/route'),
    request: get('/api/settings/render-models'),
    expectStatus: 200,
    note: 'EZD-1102: tiers and models; cost per render and allowance only with See company costs',
  },
  {
    order: 1350,
    file: `${API}settings/render-models/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../src/app/api/settings/render-models/route'),
    request: sendJson('PATCH', '/api/settings/render-models', {
      tiers: [
        { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k' },
        { tier: 'standard', model: 'gemini-3.1-flash-image-1k' },
        { tier: 'photoreal', model: 'gemini-3.1-flash-image-4k' },
      ],
    }),
    expectStatus: 200,
    note: 'EZD-1102: save the tier models (no dollars sent); 200 as GET, dollars only with See company costs',
  },
];
