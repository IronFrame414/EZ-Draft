// EZD-2074: the money-scan cases of api/edge-profiles/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-417: the edge profile library and Edit offered edges. The PUT offers the company's first profile on a top
  // with a rate; the GET reads it back. ratePerLf only with See sell prices.
  {
    order: 1720,
    file: `${API}edge-profiles/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/edge-profiles/route'),
    request: get('/api/edge-profiles'),
    expectStatus: 200,
    note: 'EZD-417: the library; 200 { profiles } (no price is stored on a profile)',
  },
  // EZD-1617: Settings › Catalog "Custom profile"; the [id] cases change and remove it.
  {
    order: 1721,
    file: `${API}edge-profiles/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/edge-profiles/route'),
    request: sendJson('POST', '/api/edge-profiles', { name: 'Money scan edge', thickness: 1.25, radius: 0.625 }),
    expectStatus: 201,
    after: (body, env) => {
      env.created.set('edgeProfileId', (body as { profile: { id: string } }).profile.id);
    },
    note: 'EZD-1617: add a custom edge profile; 201 { profile } (no price is stored on a profile)',
  },
];
