// EZD-2147 on the local stack (Josh Q-0933, 2026-12-11; security audit N2; 13b R2 puts allowance amounts and sell
// prices behind See sell prices; AC-EZD-2147-1, -2, -3). The Selections PDF of a send whose `shared` has
// `allowanceSummary: true` (EZD-1609) needs See sell prices as well as Send to client, in project_selections_pdf's
// answer (the route's 403) and in the storage policy storage_exports_selections_select; a send without it downloads as
// before, and the client's own download through their link is unchanged. Another company's member is refused either
// way (CLAUDE.md rule 4).
// AC-EZD-2147-4 (the gate passes): the gate's test step runs this file, the route tests
// (app/src/app/api/projects/[id]/selections-pdf/route.test.ts) and the Export menu test (selections-entry.test.ts).
//
// Fixture: company A with two projects, each with one approved client send (a selection_set row) and its PDF at
// exports/<tenant>/<project>/selections/<send>.pdf: "plain" without the allowance summary, "summary" with it. Members
// of A: one with Send to client only, one with Send to client and See sell prices. A member of company B holding both.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { selectionsPdfPath } from '../jobs/handlers/selections-pdf';
import {
  clientSelectionsPdfLink,
  projectSelectionsPdfLink,
  projectSelectionsPdfNeedsSellPrices,
} from './selections-pdf-file';
import { newClientToken } from './token';

const PDF = Buffer.from('%PDF-1.4\n%EZD-2147 test\n%%EOF\n');

describe('EZD-2147 Selections PDF with the allowance summary needs See sell prices', () => {
  let release: (() => Promise<void>) | undefined;
  let tA = '';
  let tB = '';
  let pPlain = '';
  let pSummary = '';
  let sendPlain = '';
  let sendSummary = '';
  let summaryToken = '';
  let sendOnly: Session;
  let both: Session;
  let other: Session;
  const paths: string[] = [];

  async function approvedSend(project: string, shared: Record<string, unknown>) {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tA}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
    const made = newClientToken();
    const [s] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
      values (${tA}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${made.hash},
        now() + interval '30 days', ${sql.json(shared as never)})
      returning id`;
    await sql`
      insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
        verified_email, signature_path, approved_tz)
      values (${tA}::uuid, ${project}::uuid, ${s!.id}::uuid, ${v!.id}::uuid, '[]'::jsonb, 'Jo Hendricks',
        'jo@example.com', ${`${tA}/${project}/approvals/${randomUUID()}.png`}, 'America/Chicago')`;
    // The approval queued the PDF job; the file is put here instead.
    await sql`delete from public.job where tenant_id = ${tA}::uuid and project_id = ${project}::uuid`;
    const path = selectionsPdfPath(tA, project, s!.id);
    const { error } = await adminDb()
      .storage.from('exports')
      .upload(path, PDF, { contentType: 'application/pdf', upsert: true });
    if (error) throw error;
    paths.push(path);
    return { id: s!.id, token: made.token };
  }

  const signs = async (who: Session, path: string) =>
    (await who.serverDb.storage.from('exports').createSignedUrl(path, 60)).data?.signedUrl ?? null;
  const reads = async (who: Session, path: string) =>
    (await who.serverDb.storage.from('exports').download(path)).data ?? null;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pPlain, pSummary] = await createProjects(tA, 2);
    sendPlain = (await approvedSend(pPlain!, { offers: [] })).id;
    const summary = await approvedSend(pSummary!, { offers: [], allowanceSummary: true });
    sendSummary = summary.id;
    summaryToken = summary.token;

    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'send_to_client', 'export']);
    sendOnly = await signIn(a.email);
    const b = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, b.membershipId, [
      'view_projects',
      'send_to_client',
      'see_sell_prices',
      'export',
    ]);
    both = await signIn(b.email);
    const o = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, o.membershipId, [
      'view_projects',
      'send_to_client',
      'see_sell_prices',
      'export',
    ]);
    other = await signIn(o.email);
  }, 240000);

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('exports').remove(paths);
      await adminDb().from('job').delete().in('tenant_id', [tA, tB]);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('project_selections_pdf says whether the newest approved send has the allowance summary', async () => {
    const plain = await sendOnly.serverDb.rpc('project_selections_pdf', { p_project: pPlain });
    expect(plain.error).toBeNull();
    expect(plain.data).toMatchObject({ sentPackageId: sendPlain, allowanceSummary: false });
    const summary = await sendOnly.serverDb.rpc('project_selections_pdf', { p_project: pSummary });
    expect(summary.data).toMatchObject({ sentPackageId: sendSummary, allowanceSummary: true });
  }, 60000);

  it('AC-EZD-2147-1: Send to client without See sell prices is refused the allowance-summary PDF, in the link and in storage', async () => {
    expect(
      await projectSelectionsPdfLink(sendOnly.serverDb, tA, pSummary, { seeSellPrices: false }),
    ).toEqual({
      status: 'sell_prices_required',
    });
    const path = selectionsPdfPath(tA, pSummary, sendSummary);
    expect(await signs(sendOnly, path)).toBeNull();
    expect(await reads(sendOnly, path)).toBeNull();
    // Saying it holds See sell prices does not get past the storage policy: the file is refused, so not ready.
    expect(
      (await projectSelectionsPdfLink(sendOnly.serverDb, tA, pSummary, { seeSellPrices: true }))
        .status,
    ).not.toBe('ready');
  }, 60000);

  it('AC-EZD-2147-1: a send without the allowance summary downloads as today without See sell prices', async () => {
    const link = await projectSelectionsPdfLink(sendOnly.serverDb, tA, pPlain, {
      seeSellPrices: false,
    });
    expect(link).toMatchObject({ status: 'ready', sentPackageId: sendPlain });
    expect((await fetch((link as { url: string }).url)).status).toBe(200);
    expect(await reads(sendOnly, selectionsPdfPath(tA, pPlain, sendPlain))).not.toBeNull();
  }, 60000);

  it('AC-EZD-2147-2: a member with both permissions downloads either PDF', async () => {
    for (const [project, send] of [
      [pSummary, sendSummary],
      [pPlain, sendPlain],
    ] as const) {
      const link = await projectSelectionsPdfLink(both.serverDb, tA, project, {
        seeSellPrices: true,
      });
      expect(link).toMatchObject({ status: 'ready', sentPackageId: send });
      expect((await fetch((link as { url: string }).url)).status).toBe(200);
      expect(await reads(both, selectionsPdfPath(tA, project, send))).not.toBeNull();
    }
  }, 60000);

  it('AC-EZD-2147-2: the Export menu is told the PDF needs See sell prices only for the send with the summary and a member without it', async () => {
    const needs = (who: Session, project: string, seeSellPrices: boolean) =>
      projectSelectionsPdfNeedsSellPrices(who.serverDb, project, { seeSellPrices });
    expect(await needs(sendOnly, pSummary, false)).toBe(true);
    expect(await needs(sendOnly, pPlain, false)).toBe(false);
    expect(await needs(both, pSummary, true)).toBe(false);
    expect(await needs(both, pPlain, true)).toBe(false);
    // Another company's member learns nothing about A's send (the project is out of reach).
    expect(await needs(other, pSummary, false)).toBe(false);
  }, 60000);

  it('AC-EZD-2147-2: the client still downloads the allowance-summary PDF through their link', async () => {
    const link = await clientSelectionsPdfLink(summaryToken);
    expect(link).toMatchObject({ status: 'ready', sentPackageId: sendSummary });
    expect((await fetch((link as { url: string }).url)).status).toBe(200);
  }, 60000);

  it("AC-EZD-2147-3 two companies: B's member with both permissions cannot find or read A's selections PDFs", async () => {
    for (const [project, send] of [
      [pSummary, sendSummary],
      [pPlain, sendPlain],
    ] as const) {
      const r = await other.serverDb.rpc('project_selections_pdf', { p_project: project });
      expect(r.error).toBeNull();
      expect(r.data).toBeNull();
      expect(
        await projectSelectionsPdfLink(other.serverDb, tA, project, { seeSellPrices: true }),
      ).toEqual({
        status: 'not_found',
      });
      const path = selectionsPdfPath(tA, project, send);
      expect(await signs(other, path)).toBeNull();
      expect(await reads(other, path)).toBeNull();
    }
  }, 60000);
});
