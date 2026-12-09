// EZD-1208 (AC-EZD-1208-1 "A chosen row shows the choice on the Selections card"; S18 Selections rows; S18b Choose,
// States "locked after S18 approval", Decision 2; vault/build/assumptions/EZD-1208.md Settled rows "Which offers a
// send carries", "selection table", "Events and notification"; CLAUDE.md rule 4). Against the local database:
//   - the client's choice through POST /api/c/[token]/selections comes back with the page (GET /api/c/[token]), and
//     the Selections card's row shows that choice's name;
//   - one live row per (send, offer): a change replaces the earlier choice;
//   - an offer or choice key not on the send is refused (400); an approved send refuses changes (409); a revoked or
//     expired link is not found (404);
//   - one selection.option_chosen event_log row per choice, with the edge's price difference total;
//   - one client_response notification ("chose", the version label, the offer label) to the sender and to active
//     members with Send to client whose scope includes the project; none to a member without the switch or out of
//     scope;
//   - two companies: no member reads or writes another company's rows (or any row: deny-all, reads go through
//     project_selections), and project_selections answers null for another company's project.
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { GET } from '../../app/api/c/[token]/route';
import { POST } from '../../app/api/c/[token]/selections/route';
import { chosenChoice, type ClientPageView } from '../../components/client/client-page-model';
import { newClientToken } from '../sends/token';
import { listProjectSelections } from '../sends/selections';
import type { Database } from './database.types';

const EDGE = randomUUID();
const CABINET = randomUUID();
const HARDWARE = randomUUID();

// S18b board: Eased "Included", Half bullnose and Ogee with a total; S18 board: Cabinet, Hardware rows.
const OFFERS = [
  {
    offerId: EDGE,
    kind: 'edge_profile',
    label: 'Countertop edge',
    choices: [
      { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
      { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 412.5 },
      { key: 'ogee', label: 'Ogee', priceDeltaTotal: 660 },
    ],
  },
  {
    offerId: CABINET,
    kind: 'finish',
    label: 'Cabinet',
    choices: [
      { key: 'shaker_midnight', label: 'Shaker Midnight', brand: 'Acme', finish: 'Midnight' },
      { key: 'shaker_white', label: 'Shaker White', brand: 'Acme', finish: 'White' },
    ],
  },
  {
    offerId: HARDWARE,
    kind: 'finish',
    label: 'Hardware',
    choices: [{ key: 'pull_5', label: '5" pull', brand: 'Acme', finish: 'satin brass' }],
  },
];

const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function choose(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/selections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function page(token: string): Promise<ClientPageView> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { page: ClientPageView }).page;
}

describe('EZD-1208 selection', () => {
  let tenant = '';
  let other = '';
  let projects: string[] = [];
  let otherProject = '';
  let sender: Member;
  let colleague: Member;
  let noSwitch: Member;
  let outOfScope: Member;
  let s: Session;
  // Each choice queues notification_email jobs (create_notification): like every file that makes job rows, this
  // one holds the job-queue lock shared, so sweep.db.test.ts never sees them (test-harness/jobs/queue-lock.ts).
  let release: (() => Promise<void>) | null = null;
  let so: Session;

  async function clientSend(
    t: string,
    projectId: string,
    opts: { createdBy?: string; versionNo?: number; offers?: unknown; expires?: string } = {},
  ): Promise<{ id: string; token: string; versionNo: number }> {
    const sql = harnessSql();
    // Each send of a project is the next sent version (Version N, R24 #26).
    const [{ n }] = await sql<{ n: number }[]>`
      select coalesce(max(version_no), 0)::int + 1 as n from public.model_version where project_id = ${projectId}::uuid`;
    const versionNo = opts.versionNo ?? n;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${projectId}::uuid, ${t}::uuid, '{}'::jsonb, 1, true, ${versionNo}, now()) returning id`;
    const { token, hash } = newClientToken();
    const shared = { offers: opts.offers ?? OFFERS };
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, created_by, shared)
      values (${t}::uuid, ${projectId}::uuid, ${v.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
        now() + ${opts.expires ?? '30 days'}::interval, ${opts.createdBy ?? null}, ${sql.json(shared as never)})
      returning id`;
    return { id: row.id, token, versionNo };
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    projects = await createProjects(tenant, 3);
    other = await createTenant();
    [otherProject] = await createProjects(other, 1);
    sender = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, sender.membershipId, ['view_projects', 'send_to_client']);
    colleague = await createMember({ tenantId: tenant, scope: 'listed', listed: [projects[0]] });
    await setPermissions(tenant, colleague.membershipId, ['view_projects', 'send_to_client']);
    noSwitch = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, noSwitch.membershipId, ['view_projects']);
    outOfScope = await createMember({ tenantId: tenant, scope: 'listed', listed: [projects[1]] });
    await setPermissions(tenant, outOfScope.membershipId, ['view_projects', 'send_to_client']);
    const otherMember = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, otherMember.membershipId, ['view_projects', 'send_to_client']);
    s = await signIn(sender.email);
    so = await signIn(otherMember.email);
  }, 240000);

  afterAll(async () => {
    try {
      if (tenant) await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('AC-EZD-1208-1 @smoke a chosen row shows the choice on the Selections card', async () => {
    const { token } = await clientSend(tenant, projects[0], { createdBy: sender.appUserId });
    const before = await page(token);
    expect(before.offers.map((o) => o.label)).toEqual(['Countertop edge', 'Cabinet', 'Hardware']);
    const edge = before.offers[0];
    expect(chosenChoice(edge, before.selections)).toBeNull();

    const res = await choose(token, { offerId: EDGE, choice: 'half_bullnose' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { selection: unknown }).selection).toMatchObject({
      offerId: EDGE,
      choice: 'half_bullnose',
    });

    const after = await page(token);
    expect(after.selections).toEqual({ [EDGE]: 'half_bullnose' });
    expect(chosenChoice(after.offers[0], after.selections)?.label).toBe('Half bullnose');
    // The cabinet is still open; the one-item hardware offer shows its item.
    expect(chosenChoice(after.offers[1], after.selections)).toBeNull();
    expect(chosenChoice(after.offers[2], after.selections)?.label).toBe('5" pull');
  });

  it('a change before approval replaces the earlier choice: one row per send and offer', async () => {
    const { id, token } = await clientSend(tenant, projects[0]);
    expect((await choose(token, { offerId: CABINET, choice: 'shaker_midnight' })).status).toBe(200);
    expect((await choose(token, { offerId: CABINET, choice: 'shaker_white' })).status).toBe(200);
    const rows = await harnessSql()<{ choice: string }[]>`
      select choice from public.selection where sent_package_id = ${id}::uuid`;
    expect(rows.map((r) => r.choice)).toEqual(['shaker_white']);
    expect((await page(token)).selections).toEqual({ [CABINET]: 'shaker_white' });
  });

  it('an offer or choice not on the send is refused with 400 and writes nothing', async () => {
    const { id, token } = await clientSend(tenant, projects[0]);
    expect((await choose(token, { offerId: randomUUID(), choice: 'eased' })).status).toBe(400);
    expect((await choose(token, { offerId: EDGE, choice: 'full_bullnose' })).status).toBe(400);
    expect((await choose(token, { offerId: EDGE })).status).toBe(400);
    expect((await choose(token, { offerId: EDGE, choice: 'eased', extra: 1 })).status).toBe(400);
    const rows = await harnessSql()`select 1 from public.selection where sent_package_id = ${id}::uuid`;
    expect(rows.length).toBe(0);
  });

  it('after approval the send takes no change (409), and the page says the choices are locked', async () => {
    const { id, token } = await clientSend(tenant, projects[0]);
    expect((await choose(token, { offerId: EDGE, choice: 'eased' })).status).toBe(200);
    // EZD-1211: selection_set_id now references the approval row, so the approval is a real selection_set row.
    const setId = randomUUID();
    await harnessSql()`
      insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
        printed_name, verified_email, signature_path, approved_tz)
      select ${setId}::uuid, sp.tenant_id, sp.project_id, sp.id, sp.model_version_id, '[]'::jsonb, 'Jo Client',
        'jo@example.test', sp.tenant_id::text || '/' || sp.project_id::text || '/approvals/' || ${setId} || '.png',
        'America/New_York'
      from public.sent_package sp where sp.id = ${id}::uuid`;
    await harnessSql()`update public.selection set selection_set_id = ${setId}::uuid
      where sent_package_id = ${id}::uuid`;
    const res = await choose(token, { offerId: EDGE, choice: 'ogee' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('selection_locked');
    const p = await page(token);
    expect(p.selectionsLocked).toBe(true);
    expect(p.selections).toEqual({ [EDGE]: 'eased' });
  });

  it('a revoked, expired or unknown link is not found (404)', async () => {
    const revoked = await clientSend(tenant, projects[0]);
    await harnessSql()`update public.sent_package set revoked_at = now() where id = ${revoked.id}::uuid`;
    expect((await choose(revoked.token, { offerId: EDGE, choice: 'eased' })).status).toBe(404);
    const expired = await clientSend(tenant, projects[0]);
    await harnessSql()`update public.sent_package set expires_at = now() - interval '1 second',
      created_at = now() - interval '2 days' where id = ${expired.id}::uuid`;
    expect((await choose(expired.token, { offerId: EDGE, choice: 'eased' })).status).toBe(404);
    expect((await choose(newClientToken().token, { offerId: EDGE, choice: 'eased' })).status).toBe(404);
    expect((await choose('not-a-token', { offerId: EDGE, choice: 'eased' })).status).toBe(404);
  });

  it('one selection.option_chosen row per choice, with the edge price difference total', async () => {
    const { id, token } = await clientSend(tenant, projects[0]);
    expect((await choose(token, { offerId: EDGE, choice: 'ogee' })).status).toBe(200);
    expect((await choose(token, { offerId: CABINET, choice: 'shaker_white' })).status).toBe(200);
    const rows = await harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'selection.option_chosen' and object_id = ${id}::uuid
      order by at`;
    expect(rows.map((r) => r.details)).toEqual([
      { projectId: projects[0], sentPackageId: id, offerId: EDGE, kind: 'edge_profile', choice: 'ogee', priceDeltaTotal: 660 },
      { projectId: projects[0], sentPackageId: id, offerId: CABINET, kind: 'finish', choice: 'shaker_white' },
    ]);
  });

  it('each choice notifies the sender and members with Send to client in scope, once each', async () => {
    const { token, versionNo } = await clientSend(tenant, projects[0], { createdBy: sender.appUserId });
    const sql = harnessSql();
    const since = (await sql<{ now: Date }[]>`select clock_timestamp() as now`)[0].now;
    expect((await choose(token, { offerId: CABINET, choice: 'shaker_midnight' })).status).toBe(200);
    const rows = await sql<{ user_id: string; kind: string; payload: Record<string, unknown>; link: string }[]>`
      select user_id, kind, payload, link from public.notification
      where tenant_id = ${tenant}::uuid and created_at >= ${since} and kind = 'client_response'`;
    expect(rows.map((r) => r.user_id).sort()).toEqual([sender.appUserId, colleague.appUserId].sort());
    for (const r of rows) {
      expect(r.payload).toEqual({ action: 'chose', version: `Version ${versionNo}`, item: 'Cabinet' });
      expect(r.link).toBe(`/projects/${projects[0]}`);
    }
    expect(rows.some((r) => r.user_id === noSwitch.appUserId || r.user_id === outOfScope.appUserId)).toBe(false);
  });

  it('two companies: no member reads or writes a selection row; project_selections stays in the company', async () => {
    const { id, token } = await clientSend(tenant, projects[2]);
    expect((await choose(token, { offerId: EDGE, choice: 'eased' })).status).toBe(200);
    const mine = s.serverDb as unknown as SupabaseClient<Database>;
    const theirs = so.serverDb as unknown as SupabaseClient<Database>;

    // Deny-all: not even the company's own member reads the table directly.
    for (const db of [mine, theirs]) {
      const read = await db.from('selection').select('id').eq('sent_package_id', id);
      expect(read.data ?? []).toEqual([]);
    }
    const write = await theirs.from('selection').insert({
      tenant_id: tenant,
      project_id: projects[2],
      sent_package_id: id,
      offer_id: CABINET,
      choice: 'shaker_white',
    });
    expect(write.error).not.toBeNull();
    const change = await theirs.from('selection').update({ choice: 'ogee' }).eq('sent_package_id', id).select('id');
    expect(change.data ?? []).toEqual([]);
    const gone = await theirs.from('selection').delete().eq('sent_package_id', id).select('id');
    expect(gone.data ?? []).toEqual([]);
    const anon = await anonDb({ gate: true }).from('selection').select('id').eq('sent_package_id', id);
    expect(anon.data ?? []).toEqual([]);
    const rows = await harnessSql()<{ choice: string }[]>`
      select choice from public.selection where sent_package_id = ${id}::uuid`;
    expect(rows.map((r) => r.choice)).toEqual(['eased']);

    // The member read: the own company sees the choice, the other company gets nothing.
    expect(await listProjectSelections(mine, projects[2])).toEqual([
      expect.objectContaining({ offerId: EDGE, choice: 'eased', sentPackageId: id }),
    ]);
    expect(await listProjectSelections(theirs, projects[2])).toBeNull();
    expect(await listProjectSelections(theirs, otherProject)).toEqual([]);
  });

  it('project_selections gives, for each offer, the newest choice across the client sends', async () => {
    const [project] = await createProjects(tenant, 1);
    const first = await clientSend(tenant, project);
    expect((await choose(first.token, { offerId: EDGE, choice: 'eased' })).status).toBe(200);
    expect((await choose(first.token, { offerId: CABINET, choice: 'shaker_white' })).status).toBe(200);
    const second = await clientSend(tenant, project);
    expect((await choose(second.token, { offerId: EDGE, choice: 'ogee' })).status).toBe(200);
    const list = await listProjectSelections(s.serverDb as unknown as SupabaseClient<Database>, project);
    const byOffer = Object.fromEntries((list ?? []).map((r) => [r.offerId, [r.choice, r.sentPackageId]]));
    expect(byOffer).toEqual({ [EDGE]: ['ogee', second.id], [CABINET]: ['shaker_white', first.id] });
  });

  it('choose_selection is anon only and needs the gate header', async () => {
    const { token } = await clientSend(tenant, projects[0]);
    const hash = (await import('../sends/token')).hashClientToken(token);
    const args = { p_token_hash: hash, p_offer: EDGE, p_choice: 'eased' };
    const noGate = await anonDb({ gate: false }).rpc('choose_selection', args);
    expect(noGate.error).not.toBeNull();
    const member = await s.serverDb.rpc('choose_selection', args);
    expect(member.error).not.toBeNull();
    const ok = await anonDb({ gate: true }).rpc('choose_selection', args);
    expect(ok.error).toBeNull();
    expect((ok.data as { status: string }).status).toBe('chosen');
    void other;
  });
});

// CLAUDE.md rule 4: the shared two-company check of the selection table.
describeTenantIsolation('selection', {
  makeRow: async (tenantId, ctx) => {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${ctx.projectIds[0]}::uuid, ${tenantId}::uuid, '{}'::jsonb, 1) returning id`;
    const [sp] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenantId}::uuid, ${ctx.projectIds[0]}::uuid, ${v.id}::uuid, 'client', '["c@example.test"]'::jsonb,
        ${newClientToken().hash}, now() + interval '1 day') returning id`;
    return {
      tenant_id: tenantId,
      project_id: ctx.projectIds[0],
      sent_package_id: sp.id,
      offer_id: randomUUID(),
      choice: 'eased',
    };
  },
});
