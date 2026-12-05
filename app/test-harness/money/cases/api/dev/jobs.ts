// EZD-2074: the money-scan cases of api/dev/jobs/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, field, type MoneyCaseEntry, sendJson } from '../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 140,
    file: `${API}dev/jobs/route.ts`,
    method: 'POST',
    load: () => import('../../../../../src/app/api/dev/jobs/route'),
    request: async (env) =>
      sendJson('POST', '/api/dev/jobs', { projectId: env.projectId, steps: 1, stepMs: 0 })(),
    expectStatus: 201,
    after: (body, env) => env.created.set('jobId', field(body, 'job', 'id')),
  },
];
