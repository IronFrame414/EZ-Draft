// EZD-1010: the money-scan cases of api/projects/[id]/design-options/cost-lines/route.ts (an option's internal cost
// lines: unitCost is design_option_cost_line.unit_cost, a company cost). A member without See company costs is refused
// (403, no body). The PUT case makes its own design_option object in the project first. Both writes need the edit lock
// and the earlier cases leave the run's project lock released, so the PUT case hands the lock to the run's member and
// the last GET case (order 2230, after the copy case) puts the holder back as it was. Test-only.
import { API, get, type CaseEnv, type MoneyCaseEntry, sendJson } from '../../../../../route-cases';
import { harnessSql } from '../../../../../../rls/fixtures';

const OPTION = '80000000-0000-4000-8000-0000000010b0';

async function ensureOption(env: CaseEnv): Promise<void> {
  await harnessSql()`
    insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
      updated_by, deleted)
    values (${env.projectId}::uuid, ${OPTION}::uuid, ${env.tenantId}::uuid, 'design_option',
      ${harnessSql().json({
        groupId: '70000000-0000-4000-8000-0000000010b0',
        groupName: 'Money scan · faux beams',
        label: 'B',
        name: 'Money scan option',
        status: 'draft',
        modelDelta: [],
      })}, 7, 1, ${env.member.appUserId}::uuid, false)
    on conflict do nothing`;
}

const LOCK_KEY = 'ezd1010LockHolder';

async function takeLock(env: CaseEnv): Promise<void> {
  const [row] = await harnessSql()<{ holder: string | null }[]>`
    select holder_app_user_id::text as holder from public.edit_lock where project_id = ${env.projectId}::uuid`;
  if (row === undefined) return; // Nobody ever held it: epoch 0 is writable.
  env.created.set(LOCK_KEY, row.holder ?? '');
  await harnessSql()`
      update public.edit_lock set holder_app_user_id = ${env.member.appUserId}::uuid, since = coalesce(since, now())
      where project_id = ${env.projectId}::uuid`;
}

async function giveLockBack(env: CaseEnv): Promise<void> {
  const before = env.created.get(LOCK_KEY);
  if (before === undefined) return;
  await harnessSql()`
    update public.edit_lock set holder_app_user_id = ${before === '' ? null : before}::uuid,
      since = case when ${before === ''} then null else since end
    where project_id = ${env.projectId}::uuid`;
  env.created.delete(LOCK_KEY);
}

export const CASES: readonly MoneyCaseEntry[] = [
  {
    order: 2200,
    file: `${API}projects/[id]/design-options/cost-lines/route.ts`,
    method: 'PUT',
    load: () => import('../../../../../../../src/app/api/projects/[id]/design-options/cost-lines/route'),
    request: async (env) => {
      await ensureOption(env);
      await takeLock(env);
      return {
        ...(await sendJson('PUT', `/api/projects/${env.projectId}/design-options/cost-lines`, {
          optionId: OPTION,
          lines: [{ item: '6x8 box beam', qty: 3, unitCost: 412.5 }],
        })()),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-1010: set an option cost line; 200 { lines } carries unitCost (company cost)',
  },
  {
    order: 2210,
    file: `${API}projects/[id]/design-options/cost-lines/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/design-options/cost-lines/route'),
    request: async (env) => ({
      ...(await get(`/api/projects/${env.projectId}/design-options/cost-lines`)()),
      params: { id: env.projectId },
    }),
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-1010: the option cost lines; unitCost (company cost) only with See company costs',
  },
  {
    order: 2230,
    file: `${API}projects/[id]/design-options/cost-lines/route.ts`,
    method: 'GET',
    load: () => import('../../../../../../../src/app/api/projects/[id]/design-options/cost-lines/route'),
    request: async (env) => {
      await giveLockBack(env);
      return {
        ...(await get(`/api/projects/${env.projectId}/design-options/cost-lines`)()),
        params: { id: env.projectId },
      };
    },
    expectStatus: 200,
    expectStatusWithout: { permission: 'see_company_costs', status: 403 },
    note: 'EZD-1010: the lines after the copy (the lock handed back first)',
  },
];
