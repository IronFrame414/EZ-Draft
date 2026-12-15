// EZD-2074: the money-scan cases of api/projects/[id]/exports/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { adminDb } from '../../../../../rls/fixtures';
import { API, get, type MoneyCaseEntry, sendJson } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-715: start a PDF export of the permit set; the answer is the job id only (no money).
  {
    order: 230,
    file: `${API}projects/[id]/exports/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/exports/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/exports`, {
        // EZD-2119: a PDF export carries the Q-0209 tick, as the app sends it.
        acknowledged: true,
        set: 'permit',
      })()),
      params: { id: env.projectId },
    }),
    expectStatus: 202,
    expectStatusWithout: { permission: 'export', status: 403 },
    note: 'EZD-715: the export job id (no money)',
  },
  // EZD-721: the signed links of a finished export the member started (one made here, with no files); names and links
  // only (no money).
  {
    order: 240,
    file: `${API}projects/[id]/exports/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/exports/route'),
    request: async (env) => {
      const job = await adminDb()
        .from('job')
        .insert({
          tenant_id: env.tenantId,
          project_id: env.projectId,
          kind: 'export',
          payload: {},
          status: 'done',
          max_attempts: 3,
          progress: 100,
          result: { files: [] },
          created_by: env.member.appUserId,
        })
        .select('id')
        .single();
      if (job.error) throw job.error;
      return {
        ...(await get(`/api/projects/${env.projectId}/exports?job=${job.data.id}`)()),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    expectStatusWithout: { permission: 'export', status: 403 },
    note: 'EZD-721: export file names and signed links (no money)',
  },
];
