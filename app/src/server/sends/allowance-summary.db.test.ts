// EZD-1609 AC-EZD-1609-2 (assumptions EZD-1609 Settled "AC added": "a send with the allowance box ticked produces a
// selections PDF whose last page lists each allowance category with item sell prices and totals; the same send unticked
// contains no '$'"; Settled "Optional allowance summary": "For each allowance category it lists the chosen and placed
// catalog items of that category with their sell price (the project price snapshot when one exists, else the catalog
// sell) and the category total. No cost and no markup"; "Category to allowance category": "An item with no allowance
// category of its own falls under its category's").
//
// Fixture: Shaker Door (cabinets, chosen in the send, sell $450.00, no allowance of its own; Cabinets falls under the
// "Cabinets" allowance), Quartz top (countertops, placed: a project price snapshot of $1,850.00 over a catalog sell of
// $2,000.00, allowance "Countertops"), Farm Sink (plumbing, chosen, no allowance anywhere: not listed). Expected last
// page: "Allowance summary", Cabinets: Shaker Door $450.00, Total $450.00; Countertops: Quartz top $1,850.00, Total
// $1,850.00. The unticked send's PDF has no "$". mark_send_allowance_summary needs Send to client and See sell prices,
// and marks only the caller's own fresh client send (two-company test, CLAUDE.md rule 4).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { selectionsPdfPath, writeSelectionsFile } from '../jobs/handlers/selections-pdf';
import { hashClientToken, newClientToken } from './token';

async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    pages.push(
      ((await page.getTextContent()).items as { str?: string }[]).map((i) => i.str ?? '').join(' ').replace(/\s+/g, ' '),
    );
  }
  return pages;
}

describe('EZD-1609 selections PDF allowance summary', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let version = '';
  let owner: Member;
  let ownerSession: Session;
  let noSell: Session;
  let otherCompany: Session;
  const shaker = randomUUID();
  const quartz = randomUUID();
  const sink = randomUUID();
  const FINISH = randomUUID();
  const SINK = randomUUID();
  const written: string[] = [];

  const makeSend = async (createdBy: string) => {
    const shared = {
      offers: [
        {
          offerId: FINISH,
          kind: 'finish',
          label: 'Cabinet doors',
          choices: [{ key: shaker, label: 'Shaker Door', catalogItemId: shaker }],
        },
        {
          offerId: SINK,
          kind: 'finish',
          label: 'Sink',
          choices: [{ key: sink, label: 'Farm Sink', catalogItemId: sink }],
        },
      ],
    };
    const sql = harnessSql();
    const made = newClientToken();
    expect(hashClientToken(made.token)).toBe(made.hash);
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at,
        shared, created_by)
      values (${tA}::uuid, ${pA}::uuid, ${version}::uuid, 'client', '["jo@example.com"]'::jsonb, ${made.hash},
        now() + interval '30 days', ${sql.json(shared as never)}, ${createdBy}::uuid)
      returning id`;
    return row!.id;
  };

  const approve = async (sendId: string) => {
    const signature = `${tA}/${pA}/approvals/${sendId}.png`;
    const bytes = await sharp({ create: { width: 80, height: 30, channels: 3, background: { r: 0, g: 0, b: 0 } } })
      .png()
      .toBuffer();
    const { error } = await adminDb().storage.from('exports').upload(signature, bytes, {
      contentType: 'image/png',
      upsert: true,
    });
    if (error) throw error;
    written.push(signature);
    const items = [
      { offerId: FINISH, kind: 'finish', label: 'Cabinet doors', choiceKey: shaker, choice: 'Shaker Door' },
      { offerId: SINK, kind: 'finish', label: 'Sink', choiceKey: sink, choice: 'Farm Sink' },
    ];
    await harnessSql()`
      insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
        verified_email, signature_path, approved_tz)
      values (${tA}::uuid, ${pA}::uuid, ${sendId}::uuid, ${version}::uuid, ${harnessSql().json(items as never)},
        'Jo Hendricks', 'jo@example.com', ${signature}, 'America/Chicago')`;
  };

  const pdfFor = async (sendId: string) => {
    const out = await writeSelectionsFile(adminDb() as never, { tenantId: tA, projectId: pA, sentPackageId: sendId });
    written.push(out.path);
    const { data, error } = await adminDb().storage.from('exports').download(out.path);
    if (error || data === null) throw error ?? new Error('no pdf');
    return pdfPages(new Uint8Array(await data.arrayBuffer()));
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tA}::uuid, 'Jo Hendricks', 'jo@example.com')
      returning id`;
    await sql`update public.project set name = 'Golfview Kitchen', customer_id = ${c!.id}::uuid where id = ${pA}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${pA}::uuid, ${tA}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
    version = v!.id;

    const [cab] = await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Cabinets') returning id`;
    await sql`insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Countertops')`;
    await sql`
      insert into public.catalog_category (tenant_id, key, is_custom, allowance_category_id)
      values (${tA}::uuid, 'cabinets', false, ${cab!.id}::uuid)`;
    await sql`
      insert into public.catalog_item (id, tenant_id, category, name, unit_cost, sell_price, allowance_category) values
        (${shaker}::uuid, ${tA}::uuid, 'cabinets', 'Shaker Door', 300.00, 450.00, null),
        (${quartz}::uuid, ${tA}::uuid, 'countertops', 'Quartz top', 1400.00, 2000.00, 'Countertops'),
        (${sink}::uuid, ${tA}::uuid, 'plumbing_fixtures', 'Farm Sink', 500.00, 700.00, null)`;
    await sql`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tA}::uuid, ${pA}::uuid, ${quartz}::uuid, 1300.00, 1850.00)`;

    owner = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, owner.membershipId, ['view_projects', 'send_to_client', 'see_sell_prices']);
    ownerSession = await signIn(owner.email);
    const plain = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, plain.membershipId, ['view_projects', 'send_to_client']);
    noSell = await signIn(plain.email);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects', 'send_to_client', 'see_sell_prices']);
    otherCompany = await signIn(b.email);
  }, 240000);

  afterAll(async () => {
    try {
      if (written.length > 0) await adminDb().storage.from('exports').remove(written);
      await adminDb().from('job').delete().in('tenant_id', [tA, tB]);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('mark_send_allowance_summary: See sell prices and the caller\'s own send only', async () => {
    const sendId = await makeSend(owner.appUserId);
    const mark = (s: Session) =>
      s.serverDb.rpc('mark_send_allowance_summary', { p_sent_package: sendId } as never);
    expect((await mark(noSell)).error?.code).toBe('42501');
    expect((await mark(otherCompany)).error?.code).toBe('P0002');
    const [before] = await harnessSql()<{ shared: Record<string, unknown> }[]>`
      select shared from public.sent_package where id = ${sendId}::uuid`;
    expect(before?.shared.allowanceSummary).toBeUndefined();
    expect((await mark(ownerSession)).error).toBeNull();
    const [after] = await harnessSql()<{ shared: Record<string, unknown> }[]>`
      select shared from public.sent_package where id = ${sendId}::uuid`;
    expect(after?.shared.allowanceSummary).toBe(true);
    expect(selectionsPdfPath(tA, pA, sendId)).toContain('/selections/');
  });

  it('AC-EZD-1609-2: ticked, the last page lists each allowance category with sell prices and totals', async () => {
    const sendId = await makeSend(owner.appUserId);
    const r = await ownerSession.serverDb.rpc('mark_send_allowance_summary', { p_sent_package: sendId } as never);
    expect(r.error).toBeNull();
    await approve(sendId);
    const pages = await pdfFor(sendId);
    const last = pages.at(-1)!;
    expect(last).toContain('Allowance summary');
    expect(last).toContain('Price');
    expect(last.indexOf('Cabinets')).toBeLessThan(last.indexOf('Countertops'));
    expect(last).toMatch(/Cabinets.*Shaker Door \$450\.00 Total \$450\.00/);
    expect(last).toMatch(/Countertops.*Quartz top \$1,850\.00 Total \$1,850\.00/);
    expect(last).not.toContain('Farm Sink');
    // No cost and no catalog sell where a snapshot exists.
    for (const amount of ['300.00', '1,400.00', '1,300.00', '2,000.00', '700.00']) expect(last).not.toContain(amount);
    // Every page before it keeps EZD-1212's no-"$" rule.
    for (const page of pages.slice(0, -1)) expect(page).not.toContain('$');
  });

  it('AC-EZD-1609-2: the same send unticked contains no "$"', async () => {
    const sendId = await makeSend(owner.appUserId);
    await approve(sendId);
    const pages = await pdfFor(sendId);
    expect(pages.join(' ')).not.toContain('$');
    expect(pages.join(' ')).not.toContain('Allowance summary');
  });
});
