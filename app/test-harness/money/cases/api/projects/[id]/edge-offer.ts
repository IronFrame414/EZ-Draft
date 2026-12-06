// EZD-2074: the money-scan cases of api/projects/[id]/edge-offer/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { adminDb, harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1730,
    file: `${API}projects/[id]/edge-offer/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../src/app/api/projects/[id]/edge-offer/route'),
    request: async (env) => {
      await harnessSql()`select private.seed_edge_profiles(${env.tenantId}::uuid)`;
      const { data, error } = await adminDb()
        .from('edge_profile')
        .select('id')
        .eq('tenant_id', env.tenantId)
        .order('position')
        .limit(1)
        .single();
      if (error || !data) throw new Error(`edge_profile read failed: ${error?.code}`);
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/edge-offer`, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ pieceId: randomUUID(), choices: [{ profileId: data.id, ratePerLf: 12 }] }),
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    note: 'EZD-417: Edit offered edges; 200 { offer } (ratePerLf only with See sell prices)',
  },
  {
    order: 1740,
    file: `${API}projects/[id]/edge-offer/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../src/app/api/projects/[id]/edge-offer/route'),
    request: async (env) => ({
      request: new Request(`${BASE}/api/projects/${env.projectId}/edge-offer`),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    note: 'EZD-417: the offers; 200 { offers } (ratePerLf only with See sell prices)',
  },
];
