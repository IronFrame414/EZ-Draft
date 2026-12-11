// EZD-1618 AC-EZD-1618-2 ("With a $3,000.00 Tile budget and chosen tile items totalling $3,250.00, the selections PDF
// allowance page shows Budget $3,000.00 and "Over by $250.00"; with $3,500.00 it shows "Under by $250.00" (Q-0793)"),
// end to end through the selections PDF job (writeSelectionsFile) with the budget stored in allowance_budget.
// Fixture as app/src/server/sends/allowance-summary.db.test.ts: an approved client send with the allowance summary
// ticked; Floor tile (sell $1,250.00) and Wall tile (sell $2,000.00), both in the "Tile" allowance category, chosen in
// the send (total $3,250.00); "Cabinets" has a chosen Shaker Door ($450.00) and no budget (items and total only).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../test-harness/rls/fixtures';
import { writeSelectionsFile } from '../jobs/handlers/selections-pdf';
import { hashClientToken, newClientToken } from '../sends/token';

async function lastPage(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const page = await pdf.getPage(pdf.numPages);
  return ((await page.getTextContent()).items as { str?: string }[])
    .map((i) => i.str ?? '')
    .join(' ')
    .replace(/\s+/g, ' ');
}

describe('EZD-1618 allowance budget on the selections PDF (database)', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let version = '';
  let tile = '';
  let creator = '';
  const floor = randomUUID();
  const wall = randomUUID();
  const shaker = randomUUID();
  const offers = [randomUUID(), randomUUID(), randomUUID()] as const;
  const written: string[] = [];

  const sendAndApprove = async () => {
    const choices = [
      { offerId: offers[0], id: floor, label: 'Floor tile' },
      { offerId: offers[1], id: wall, label: 'Wall tile' },
      { offerId: offers[2], id: shaker, label: 'Shaker Door' },
    ];
    const shared = {
      allowanceSummary: true,
      offers: choices.map((c) => ({
        offerId: c.offerId,
        kind: 'finish',
        label: c.label,
        choices: [{ key: c.id, label: c.label, catalogItemId: c.id }],
      })),
    };
    const sql = harnessSql();
    const made = newClientToken();
    expect(hashClientToken(made.token)).toBe(made.hash);
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at,
        shared, created_by)
      values (${tA}::uuid, ${pA}::uuid, ${version}::uuid, 'client', '["jo@example.com"]'::jsonb, ${made.hash},
        now() + interval '30 days', ${sql.json(shared as never)}, ${creator}::uuid)
      returning id`;
    const sendId = row!.id;
    const signature = `${tA}/${pA}/approvals/${sendId}.png`;
    const png = await sharp({ create: { width: 80, height: 30, channels: 3, background: { r: 0, g: 0, b: 0 } } })
      .png()
      .toBuffer();
    const up = await adminDb().storage.from('exports').upload(signature, png, { contentType: 'image/png', upsert: true });
    if (up.error) throw up.error;
    written.push(signature);
    const items = choices.map((c) => ({
      offerId: c.offerId,
      kind: 'finish',
      label: c.label,
      choiceKey: c.id,
      choice: c.label,
    }));
    await sql`
      insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
        verified_email, signature_path, approved_tz)
      values (${tA}::uuid, ${pA}::uuid, ${sendId}::uuid, ${version}::uuid, ${sql.json(items as never)},
        'Jo Hendricks', 'jo@example.com', ${signature}, 'America/Chicago')`;
    return sendId;
  };

  const pdfPage = async (sendId: string) => {
    const out = await writeSelectionsFile(adminDb() as never, { tenantId: tA, projectId: pA, sentPackageId: sendId });
    written.push(out.path);
    const { data, error } = await adminDb().storage.from('exports').download(out.path);
    if (error || data === null) throw error ?? new Error('no pdf');
    return lastPage(new Uint8Array(await data.arrayBuffer()));
  };

  const setBudget = async (amount: number) => {
    await harnessSql()`
      insert into public.allowance_budget (tenant_id, project_id, allowance_category_id, budget_amount)
      values (${tA}::uuid, ${pA}::uuid, ${tile}::uuid, ${amount})
      on conflict (project_id, allowance_category_id) do update set budget_amount = excluded.budget_amount`;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tA}::uuid, 'Jo Hendricks', 'jo@example.com')
      returning id`;
    await sql`update public.project set name = 'Golfview Bath', customer_id = ${c!.id}::uuid where id = ${pA}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${pA}::uuid, ${tA}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
    version = v!.id;
    tile = (await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Tile') returning id`)[0]!.id;
    await sql`insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Cabinets')`;
    await sql`
      insert into public.catalog_item (id, tenant_id, category, name, unit_cost, sell_price, allowance_category) values
        (${floor}::uuid, ${tA}::uuid, 'tile', 'Floor tile', 900.00, 1250.00, 'Tile'),
        (${wall}::uuid, ${tA}::uuid, 'tile', 'Wall tile', 1500.00, 2000.00, 'Tile'),
        (${shaker}::uuid, ${tA}::uuid, 'cabinets', 'Shaker Door', 300.00, 450.00, 'Cabinets')`;
    creator = (await createMember({ tenantId: tA, scope: 'all' })).appUserId;
  }, 240000);

  afterAll(async () => {
    try {
      if (written.length > 0) await adminDb().storage.from('exports').remove(written);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1618-2: a $3,000.00 Tile budget shows Budget $3,000.00 and "Over by $250.00"', async () => {
    await setBudget(3000);
    const page = await pdfPage(await sendAndApprove());
    expect(page).toContain('Allowance summary');
    expect(page).toMatch(/Price Budget/);
    expect(page).toMatch(/Tile Floor tile \$1,250\.00 Wall tile \$2,000\.00 Total \$3,250\.00 \$3,000\.00 Over by \$250\.00/);
    // Cabinets has no budget: items and total only.
    expect(page).toMatch(/Cabinets Shaker Door \$450\.00 Total \$450\.00 Tile/);
  });

  it('AC-EZD-1618-2: with $3,500.00 it shows "Under by $250.00"', async () => {
    await setBudget(3500);
    const page = await pdfPage(await sendAndApprove());
    expect(page).toMatch(/Total \$3,250\.00 \$3,500\.00 Under by \$250\.00/);
    expect(page).not.toContain('Over by');
  });
});
