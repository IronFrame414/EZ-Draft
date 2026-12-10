// EZD-2074: the money-scan cases of api/projects/[id]/field-actions/route.ts (moved unchanged from route-cases.ts).
// `order` is the run position across all case files (cases/index.ts sorts by it), so a case that reads an id from
// env.created runs after the case that sets it. Test-only.
import { randomUUID } from 'node:crypto';
import { harnessSql } from '../../../../../rls/fixtures';
import { API, BASE, JSON_HEADERS, type MoneyCaseEntry } from '../../../../route-cases';

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 1070,
    file: `${API}projects/[id]/field-actions/route.ts`,
    method: 'POST',
    load: () => import('../../../../../../src/app/api/projects/[id]/field-actions/route'),
    request: async (env) => {
      // EZD-1407: a measurement names the field pack issue the phone was viewing, so the case issues one.
      const [version] = await harnessSql()<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version)
        values (${env.projectId}::uuid, ${env.tenantId}::uuid, '{"objects":[]}'::jsonb, 1)
        returning id`;
      const [issue] = await harnessSql()<{ id: string }[]>`
        insert into public.field_pack_issue (tenant_id, project_id, model_version_id)
        values (${env.tenantId}::uuid, ${env.projectId}::uuid, ${version!.id}::uuid)
        returning id`;
      return {
        request: new Request(`${BASE}/api/projects/${env.projectId}/field-actions`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'x-ezdraft-membership': env.member.membershipId },
          body: JSON.stringify({
            id: randomUUID(),
            deviceId: randomUUID(),
            kind: 'measurement',
            ops: {
              issueId: issue!.id,
              roomId: null,
              objectId: null,
              a: { x: 0, y: 0 },
              b: { x: 144, y: 0 },
              measured: 144,
              drawing: 144,
              note: null,
            },
            baseVersionId: null,
            queuedAt: Date.now(),
            photo: null,
          }),
        }),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    note: 'EZD-1402: records a queued field action; 200 { status, syncedAt } (no money)',
  },
];
