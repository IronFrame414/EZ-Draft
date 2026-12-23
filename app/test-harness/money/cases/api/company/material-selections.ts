// EZD-3131: the money-scan cases of api/company/material-selections/route.ts (the company selections catalog: kind,
// name and the kind's values; the table has no cost or price). The POST saves the project selection the
// projects/[id]/material-selections POST case made (order 2500) and sets env.created companySelectionId for the
// cases after it. Test-only.
import { API, field, get, made, type MoneyCaseEntry, sendJson } from '../../../route-cases';

const load = () => import('../../../../../src/app/api/company/material-selections/route');
const FILE = `${API}company/material-selections/route.ts`;

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2521,
    file: FILE,
    method: 'POST',
    load,
    request: async (env) =>
      sendJson('POST', '/api/company/material-selections', {
        projectId: env.projectId,
        selectionId: made(env, 'materialSelectionId'),
      })(),
    expectStatus: 201,
    after: (body, env) => env.created.set('companySelectionId', field(body, 'selection', 'id')),
    note: 'EZD-3131: Save to company catalog; 201 { selection } (no money)',
  },
  {
    order: 2522,
    file: FILE,
    method: 'GET',
    load,
    request: async () => get('/api/company/material-selections')(),
    expectStatus: 200,
    note: 'EZD-3131: the company selections; 200 { selections } (no money)',
  },
];
