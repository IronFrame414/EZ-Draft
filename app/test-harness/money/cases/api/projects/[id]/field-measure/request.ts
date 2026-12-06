// EZD-2074: the money-scan cases of api/projects/[id]/field-measure/request/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { API, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  // EZD-1422: Resend and Cancel of the wizard's field measure request; a project with none answers 409 not_waiting.
  {
    order: 1040,
    file: `${API}projects/[id]/field-measure/request/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-measure/request/route'),
    request: async (env) => ({
      ...(await sendJson('POST', `/api/projects/${env.projectId}/field-measure/request`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 409,
    note: 'EZD-1422: Resend of a field measure request; 200 { sentTo, link, emailSent } (no money)',
  },
  {
    order: 1050,
    file: `${API}projects/[id]/field-measure/request/route.ts`,
    method: 'DELETE',
    load: () => import('../../../../../../../src/app/api/projects/[id]/field-measure/request/route'),
    request: async (env) => ({
      ...(await sendJson('DELETE', `/api/projects/${env.projectId}/field-measure/request`, {})()),
      params: { id: env.projectId },
    }),
    expectStatus: 409,
    note: 'EZD-1422: Cancel of a field measure request; 200 { status } (no money)',
  },
];
