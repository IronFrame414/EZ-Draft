// EZD-2074: the money-scan cases of api/saved-groups/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { API, get, type MoneyCaseEntry, sendJson } from '../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-233: the Plan editor's saved groups; POST saves one lavatory as a group.
  {
    order: 1090,
    file: `${API}saved-groups/route.ts`,
    method: 'GET',
    load: () => import('../../../../src/app/api/saved-groups/route'),
    request: get('/api/saved-groups'),
    expectStatus: 200,
    note: 'EZD-233: the company saved groups with their objects; 200 { groups } (no money)',
  },
  {
    order: 1100,
    file: `${API}saved-groups/route.ts`,
    method: 'POST',
    load: () => import('../../../../src/app/api/saved-groups/route'),
    request: sendJson('POST', '/api/saved-groups', {
      name: 'Vanity set',
      data: {
        items: [
          {
            id: randomUUID(),
            type: 'fixture',
            schemaVersion: 5,
            data: {
              geometry: { center: { x: 10, y: 50 }, axis: { x: 1, y: 0 } },
              status: 'new',
              level: randomUUID(),
              attributes: { kind: 'lavatory', width: 20, depth: 18 },
            },
          },
        ],
      },
    }),
    expectStatus: 201,
  },
];
