// EZD-2074: the money-scan cases of api/projects/[id]/details/library/[libraryId]/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { newDetailData } from '@ezdraft/geometry';
import { harnessSql } from '../../../../../../../rls/fixtures';
import { API, get, type MoneyCaseEntry } from '../../../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 950,
    file: `${API}projects/[id]/details/library/[libraryId]/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../../src/app/api/projects/[id]/details/library/[libraryId]/route'),
    request: async (env) => {
      const data = newDetailData({
        number: 1,
        title: 'Tile threshold',
        scale: '3',
        start: 'blank',
        layerId: randomUUID(),
        layerName: 'Layer 1',
      });
      const [row] = await harnessSql()<{ id: string }[]>`
        insert into public.detail (tenant_id, title, scale, data)
        values (${env.tenantId}::uuid, 'Tile threshold', '3', ${harnessSql().json(data as never)})
        returning id`;
      return {
        ...(await get(`/api/projects/${env.projectId}/details/library/${row.id}`)()),
        params: { id: env.projectId, libraryId: row.id },
      };
    },
    expectStatus: 200,
    note: 'EZD-814: one library detail with its content; 200 { detail } (no money)',
  },
];
