// EZD-1411: the money-scan case of api/projects/[id]/field-pack/pdf/[issueId]/[lang]/route.ts. Test-only. The route
// answers PDF bytes (no money field can be in them); the case names an issue that is not there, so the answer is the
// JSON 404 file_not_found, scanned like every other answer.
import { API, get, type MoneyCaseEntry } from '../../../../../../../route-cases';

const ISSUE = '00000000-0000-4000-8000-000000001411';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2296,
    file: `${API}projects/[id]/field-pack/pdf/[issueId]/[lang]/route.ts`,
    method: 'GET',
    load: () =>
      import('../../../../../../../../../src/app/api/projects/[id]/field-pack/pdf/[issueId]/[lang]/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/field-pack/pdf/${ISSUE}/en`)()),
      params: { id: env.projectId, issueId: ISSUE, lang: 'en' },
    }),
    expectStatus: 404,
    note: 'EZD-1411: the field pack PDF; an issue that is not there answers 404 file_not_found (no money)',
  },
];
