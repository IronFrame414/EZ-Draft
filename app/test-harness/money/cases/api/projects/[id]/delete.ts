// EZD-2074: the money-scan cases of api/projects/[id]/delete/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1920,
    file: `${API}projects/[id]/delete/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/delete/route'),
    request: async (env) => {
      // Its own project, so the shared one stays for the other cases.
      const { data, error } = await adminDb()
        .from('project')
        .insert({ tenant_id: env.tenantId, name: 'Money delete case', address: '1 Money St', type: 'kitchen' })
        .select('id')
        .single();
      if (error || !data) throw new Error(`money delete case project: ${error?.message}`);
      const id = (data as { id: string }).id;
      return {
        request: new Request(`${BASE}/api/projects/${id}/delete`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ confirmName: 'Money delete case' }),
        }),
        params: { id },
      };
    },
    expectStatus: 200,
    note: 'EZD-124: Delete a project; 200 { deleted: true } (no money)',
  },
];
