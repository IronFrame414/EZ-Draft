// EZD-2074: the money-scan cases of api/projects/[id]/code-check/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, get, made, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-612: the code check; GET reads the latest run, POST runs Check, PATCH accepts a warning (an unknown rule is 400).
  {
    order: 980,
    file: `${API}projects/[id]/code-check/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/code-check/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/code-check`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-612: the latest code check run; 200 { run, canRun, canAccept } (no money)',
  },
  {
    order: 990,
    file: `${API}projects/[id]/code-check/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/code-check/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/code-check`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    after: (body, env) => {
      const run = (body as { run?: { runId?: string } | null }).run;
      if (run?.runId) env.created.set('codeCheckRunId', run.runId);
    },
    note: 'EZD-612: runs Check; 200 { run, canRun, canAccept } (no money)',
  },
  {
    order: 1000,
    file: `${API}projects/[id]/code-check/route.ts`,
    method: 'PATCH',
    load: () => import('../../../../../../src/app/api/projects/[id]/code-check/route'),
    request: async (env) => ({
      ...(await sendJson('PATCH', `/api/projects/${env.projectId}/code-check`, {
        runId: made(env, 'codeCheckRunId'),
        ruleId: 'ZZ-999',
        objectId: '00000000-0000-4000-8000-000000000001',
        note: 'Accepted',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 400,
    note: 'EZD-612: accepts a warning with a note; 200 { run, canRun, canAccept } (no money)',
  },
];
