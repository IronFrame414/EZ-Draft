// AC-EZD-2181-4: with version-title-rev.test.ts, ShareLinks.test.tsx and ProjectCard.test.tsx this covers the Rev N
// item (N9). AC-EZD-2181-5: it runs in the gate's unit and database test step.
// EZD-2181 (AC-EZD-2181-2 "A client send that is a permit revision reads 'Rev {n}' on the project card, the Versions
// panel and share links"; audit 2026-12-17 N9; S13 "pre-permit client sends are 'Version N'; Rev 0 at permit issue;
// changes after that are ... Rev 1, 2"). Expected values: vault/build/assumptions/EZD-719.md Settled "Numbering" (before
// Rev 0 a client send is Version N; after Rev 0 it is the next Rev N): a first send is Version 1, the issue is Rev 0,
// the second send is Version 2 and takes Rev 1.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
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
import type { Database } from '../db/database.types';
import { issuePermitSet } from '../sheets/issue-revision';
import { sendToClient } from '../sends/sends';
import { listShareLinks } from '../share-links/share-links';
import { listVersions } from '../versions/versions';
import { listProjects } from './projects';

const SEND = ['view_projects', 'edit_model', 'send_to_client', 'issue_permit_sets', 'issue_revisions'] as const;
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-2181 a client send after Rev 0 reads Rev N (database)', () => {
  let tenant = '';
  let other = '';
  let project = '';
  let before = '';
  let member: Session;
  let outsider: Session;
  let release: () => Promise<void>;

  const send = async (projectId: string) => {
    const r = await sendToClient(
      db(member),
      { projectId, note: null, set: null },
      { env: ENV, requestIp: async () => null, kick: () => {} },
    );
    if (!r.ok) throw new Error('send refused: ' + r.code);
    return r.send;
  };
  const card = async (id: string) =>
    (await listProjects(db(member), { tab: 'all', sort: 'edited', after: null })).items.find((i) => i.id === id);

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [project, before] = await createProjects(tenant, 2);
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where tenant_id = ${tenant}::uuid`;
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, [...SEND]);
    member = await signIn(a.email);
    const o = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, o.membershipId, [...SEND]);
    outsider = await signIn(o.email);

    // `before`: one send, no issue. `project`: Version 1, then Rev 0 issued, then a client send that takes Rev 1.
    await send(before);
    expect((await send(project)).versionNo).toBe(1);
    const issued = await issuePermitSet(db(member), { projectId: project, description: null, electrical: null, ip: null });
    if (!issued.ok) throw new Error('issue refused: ' + issued.code);
    expect(issued.revNo).toBe(0);
    const second = await send(project);
    expect([second.versionNo, second.revNo]).toEqual([2, 1]);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('AC-EZD-2181-2: the project card carries Rev 1 for the newest send; before Rev 0 it carries none', async () => {
    const after = await card(project);
    expect(after?.versionNo).toBe(2);
    expect(after?.revNo).toBe(1);
    const pre = await card(before);
    expect(pre?.versionNo).toBe(1);
    expect(pre?.revNo).toBeUndefined();
  });

  it('AC-EZD-2181-2: the Versions panel rows: the second send is Rev 1, the first stays Version 1', async () => {
    const rows = (await listVersions(db(member), project))!.filter((r) => r.isSent);
    expect(rows.map((r) => [r.versionNo, r.revNo])).toEqual([
      [2, 1],
      [1, null],
    ]);
  });

  it('AC-EZD-2181-2: the share link rows: the second send is Rev 1, the first has no Rev', async () => {
    const r = await listShareLinks(db(member), project);
    if (!r.ok) throw new Error(r.code);
    expect(r.links.map((l) => [l.versionNo, l.revNo])).toEqual([
      [2, 1],
      [1, null],
    ]);
  });

  it("another company's member reads none of it", async () => {
    expect(await listVersions(db(outsider), project)).toBeNull();
    const page = await listProjects(db(outsider), { tab: 'all', sort: 'edited', after: null });
    expect(page.items.map((i) => i.id)).not.toContain(project);
    const r = await listShareLinks(db(outsider), project);
    expect(r.ok).toBe(false);
  });
});
