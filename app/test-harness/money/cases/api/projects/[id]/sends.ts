// EZD-2074: the money-scan cases of api/projects/[id]/sends/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { adminDb } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1620,
    file: `${API}projects/[id]/sends/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/sends/route'),
    request: async (env) => {
      const { data, error } = await adminDb()
        .from('customer')
        .insert({
          tenant_id: env.tenantId,
          name: 'Zed Co',
          email: `zedco-${randomUUID().slice(0, 8)}@example.test`,
        })
        .select('id')
        .single();
      if (error || !data) throw new Error(`customer insert failed: ${error?.code}`);
      const set = await adminDb()
        .from('project')
        .update({ customer_id: (data as { id: string }).id })
        .eq('id', env.projectId);
      if (set.error) throw new Error(`project update failed: ${set.error.code}`);
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/sends`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ note: null }),
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 201,
    note: 'EZD-111: one send; 201 { send } (no money)',
  },
];
