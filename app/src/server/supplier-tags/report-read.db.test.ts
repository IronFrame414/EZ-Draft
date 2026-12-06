// EZD-922b on the local stack (S12 States "Loading: progress bar with lines read while reading the order report";
// AC-EZD-922b-2 "reading an order report shows progress"; vault/build/assumptions/EZD-922b.md Settled "Numbers for
// tests" "AC-2 holds the stubbed job and checks the bar reads the job's percent"; CLAUDE.md rule 4). The import job is
// written straight to the table and held (running, leased for an hour), so no runner touches it; its progress is set
// by hand: 40, then 70. Another company's member sees none of it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { reportReadState } from './supplier-tags';

type Db = Parameters<typeof reportReadState>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

describe('EZD-922b order report read state', () => {
  let release: () => Promise<void>;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let asA: Session;
  let outsider: Session;
  let report = '';
  let other = '';
  let jobId = '';

  const sourceFile = async (name: string) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at, supplier_name)
      select n.id, ${tA}::uuid, ${pA}::uuid, 'order_report', ${tA} || '/' || ${pA} || '/' || n.id, ${name},
        'application/pdf', 100, now(), '2020 Design'
      from n
      returning id`;
    return row!.id;
  };
  const heldJob = async (fileIds: string[], status: string, progress: number) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, run_id,
        lease_expires_at, started_at)
      values (${tA}::uuid, ${pA}::uuid, 'import', ${harnessSql().json({ sourceFileIds: fileIds })}, ${status}, 3,
        ${progress}, case when ${status} = 'running' then gen_random_uuid() end,
        case when ${status} = 'running' then now() + interval '1 hour' end, now())
      returning id`;
    return row!.id;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'see_company_costs']);
    asA = await signIn(a.email);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, [
      'view_projects',
      'see_company_costs',
      'edit_model',
    ]);
    outsider = await signIn(out.email);
    report = await sourceFile('2020_order_report.pdf');
    other = await sourceFile('older_report.pdf');
  }, 180000);

  afterAll(async () => {
    try {
      if (tA) await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('a report no import has read has no read state', async () => {
    expect(await reportReadState(db(asA), pA, report)).toEqual({ status: 'none' });
    expect(await reportReadState(db(asA), pA, 'not-a-uuid')).toEqual({ status: 'none' });
  });

  it('a held import job reading the report gives its percent, 40 then 70', async () => {
    jobId = await heldJob([report], 'running', 40);
    expect(await reportReadState(db(asA), pA, report)).toEqual({
      status: 'running',
      jobId,
      percent: 40,
    });
    await harnessSql()`update public.job set progress = 70 where id = ${jobId}::uuid`;
    expect(await reportReadState(db(asA), pA, report)).toEqual({
      status: 'running',
      jobId,
      percent: 70,
    });
    // The job reads only `report`: the other file still has none.
    expect(await reportReadState(db(asA), pA, other)).toEqual({ status: 'none' });
  });

  it('the finished read is done; a newer failed read wins', async () => {
    await harnessSql()`
      update public.job set status = 'done', progress = 100, finished_at = now(), run_id = null,
        lease_expires_at = null
      where id = ${jobId}::uuid`;
    expect(await reportReadState(db(asA), pA, report)).toEqual({ status: 'done', jobId });
    const failed = await heldJob([other, report], 'failed', 10);
    expect(await reportReadState(db(asA), pA, report)).toEqual({ status: 'failed', jobId: failed });
  });

  it("another company's member reads none of this company's jobs", async () => {
    expect(await reportReadState(db(outsider), pA, report)).toEqual({ status: 'none' });
    expect(await reportReadState(db(outsider), pB, report)).toEqual({ status: 'none' });
  });
});
