// EZD-1104a: the money-scan cases of api/settings/render-models/worker/route.ts, the Local render worker card (Cloud
// fallback dollars only with See company costs). `order` is the run position across all case files (cases/index.ts
// sorts by it). Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

const load = () => import('../../../../../../src/app/api/settings/render-models/worker/route');

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2400,
    file: `${API}settings/render-models/worker/route.ts`,
    method: 'GET',
    load,
    request: get('/api/settings/render-models/worker'),
    expectStatus: 200,
    note: 'EZD-1104a: the worker card; cloudUsd only with See company costs',
  },
  {
    order: 2401,
    file: `${API}settings/render-models/worker/route.ts`,
    method: 'PATCH',
    load,
    request: sendJson('PATCH', '/api/settings/render-models/worker', { localFirst: true }),
    expectStatus: 200,
    note: 'EZD-1104a: Use local worker first; answers the card as GET',
  },
  {
    order: 2402,
    file: `${API}settings/render-models/worker/route.ts`,
    method: 'POST',
    load,
    request: sendJson('POST', '/api/settings/render-models/worker', {}),
    expectStatus: 200,
    note: 'EZD-1104a: Connect worker; the one-time token, no dollars',
  },
  {
    order: 2403,
    file: `${API}settings/render-models/worker/route.ts`,
    method: 'DELETE',
    load,
    request: sendJson('DELETE', '/api/settings/render-models/worker', {}),
    expectStatus: 200,
    note: 'EZD-2240: Revoke; answers the card as GET',
  },
];
