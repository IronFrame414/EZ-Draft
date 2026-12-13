// EZD-721 (CLAUDE.md rule 4; storage_exports_own_job_select): the files of an export job open only to the member who
// started it, in their own company and on a project they can see. Another company's member, another member of the
// same company, a listed member outside the project, a job of another kind, or a file in a folder that does not match
// the job's project all stay closed; nobody writes to the folder.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const EXPORTER = ['view_projects', 'export'] as const;
const PDF = new Uint8Array([37, 80, 68, 70]);

const sign = (s: Session, path: string) =>
  (s.serverDb as unknown as SupabaseClient<Database>).storage.from('exports').createSignedUrl(path, 60);

describe('EZD-721 export job files in storage', () => {
  let tA = '';
  let pA = '';
  let pOther = '';
  let own = '';
  let render = '';
  let starter: Session;
  let colleague: Session;
  let listedOut: Session;
  let outsider: Session;
  const paths: string[] = [];

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pOther] = await createProjects(tA, 2);
    const ms = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, ms.membershipId, [...EXPORTER]);
    const mc = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, mc.membershipId, [...EXPORTER]);
    const ml = await createMember({ tenantId: tA, scope: 'listed', listed: [pOther] });
    await setPermissions(tA, ml.membershipId, [...EXPORTER]);
    const tB = await createTenant();
    const mb = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, mb.membershipId, [...EXPORTER]);
    starter = await signIn(ms.email);
    colleague = await signIn(mc.email);
    listedOut = await signIn(ml.email);
    outsider = await signIn(mb.email);
    const jobs = await adminDb()
      .from('job')
      .insert(
        [
          { kind: 'export', created_by: ms.appUserId },
          { kind: 'render', created_by: ms.appUserId },
        ].map((j) => ({
          ...j,
          tenant_id: tA,
          project_id: pA,
          payload: {},
          status: 'done',
          max_attempts: 3,
          progress: 100,
          result: {},
        })),
      )
      .select('id');
    if (jobs.error) throw jobs.error;
    [own, render] = (jobs.data as { id: string }[]).map((j) => j.id);
    paths.push(`${tA}/${pA}/${own}/combined.pdf`, `${tA}/${pA}/${render}/combined.pdf`, `${tA}/${pOther}/${own}/combined.pdf`);
    for (const path of paths) {
      const up = await adminDb().storage.from('exports').upload(path, PDF, { contentType: 'application/pdf' });
      if (up.error) throw up.error;
    }
  });

  afterAll(async () => {
    await adminDb().storage.from('exports').remove(paths);
    await cleanup();
    await closeHarness();
  });

  it('opens to the member who started the export', async () => {
    const signed = await sign(starter, `${tA}/${pA}/${own}/combined.pdf`);
    expect(signed.error).toBeNull();
    expect(signed.data?.signedUrl).toContain(`${own}/combined.pdf`);
  });

  it("stays closed to another company's member, another member and a listed member outside the project", async () => {
    for (const s of [outsider, colleague, listedOut]) {
      const signed = await sign(s, `${tA}/${pA}/${own}/combined.pdf`);
      expect(signed.data).toBeNull();
    }
  });

  it("stays closed for a job of another kind or a folder that is not the job's project", async () => {
    expect((await sign(starter, `${tA}/${pA}/${render}/combined.pdf`)).data).toBeNull();
    expect((await sign(starter, `${tA}/${pOther}/${own}/combined.pdf`)).data).toBeNull();
  });

  it('lets nobody write to the folder, not even the starter', async () => {
    const up = await (starter.serverDb as unknown as SupabaseClient<Database>).storage
      .from('exports')
      .upload(`${tA}/${pA}/${own}/extra.pdf`, PDF, { contentType: 'application/pdf' });
    expect(up.error).not.toBeNull();
    const outside = await (outsider.serverDb as unknown as SupabaseClient<Database>).storage
      .from('exports')
      .upload(`${tA}/${pA}/${own}/combined.pdf`, PDF, { contentType: 'application/pdf', upsert: true });
    expect(outside.error).not.toBeNull();
  });
});
