// EZD-1709c (AC-EZD-1709c-1): the States rows of S18 Client approval (phone) and S18b Client edge choice (phone), one
// case each. The signed-out client link of a company "Worth Properties", project "Hendricks kitchen" whose customer
// profile email is "Jo@Example.com", and a client send of version 3 with two offers (Countertop edge: Eased, Half
// bullnose; Hardware: 5" pull, Knob), written through the service-role harness as the EZD-1202 to EZD-1212 specs do.
// Expected values: S18 and S18b States; the Settled "Numbers" row (expiring banner at 7 days or less, renew for 30
// days); Q-0214 (a failed action inline with a way to try again); the wording rows of EZD-1202, EZD-1208, EZD-1210,
// EZD-1211 and EZD-1212 as en.ts holds them (client.*); the Open rows of vault/build/assumptions/EZD-1709c.md (the
// S18b check and offline line, how the S18 and S18b loading and error rows are met). No email or other live service.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { newClientToken } from '../../src/server/sends/token';
import {
  adminDb,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  setPermissions,
} from '../../test-harness/e2e/test';
import { appOriginHeaders } from '../../test-harness/e2e/same-origin';
import { expect, hold, refuse, tid, type Case, type Page } from './shared';

const EDGE = '11111111-1111-4111-8111-111111111111';
const HARDWARE = '33333333-3333-4333-8333-333333333333';
const OFFERS = [
  {
    offerId: EDGE,
    kind: 'edge_profile',
    label: 'Countertop edge',
    choices: [
      { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
      { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 412.5 },
    ],
  },
  {
    offerId: HARDWARE,
    kind: 'finish',
    label: 'Hardware',
    choices: [
      { key: 'pull', label: '5" pull' },
      { key: 'knob', label: 'Knob' },
    ],
  },
];
const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRED = 'This link has expired. Ask Worth Properties to renew it.';
const CHOICE_FAILED = "Couldn't save your choice. Try again.";

type Company = { tenant: string; project: string };
type Link = Company & { token: string; sendId: string; versionId: string };

async function company(): Promise<Company> {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
    returning id`;
  await sql`update public.project set name = 'Hendricks kitchen', customer_id = ${c!.id}::uuid
    where id = ${project}::uuid`;
  return { tenant, project };
}

// A client send of `versionNo` for the company's project, expiring `expiresIn` from now.
async function clientLink(
  o: { at?: Company; versionNo?: number; expiresIn?: string; shared?: Record<string, unknown> } = {},
): Promise<Link> {
  const at = o.at ?? (await company());
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${at.project}::uuid, ${at.tenant}::uuid, '{}'::jsonb, 1, true, ${o.versionNo ?? 3}, now()) returning id`;
  const { token, hash } = newClientToken();
  const [sp] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, created_at, expires_at, shared)
    values (${at.tenant}::uuid, ${at.project}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
      least(now(), now() + ${o.expiresIn ?? '30 days'}::interval - interval '30 days'),
      now() + ${o.expiresIn ?? '30 days'}::interval, ${sql.json((o.shared ?? { offers: OFFERS }) as never)})
    returning id`;
  return { ...at, token, sendId: sp!.id, versionId: v!.id };
}

// The send approved as the approve route records it (client-selections-pdf.spec.ts): Countertop edge Half bullnose,
// Hardware open. The selections PDF job it queues is not run here.
async function approved(l: Link) {
  const sql = harnessSql();
  const items = [
    { offerId: EDGE, kind: 'edge_profile', label: 'Countertop edge', choiceKey: 'half_bullnose', choice: 'Half bullnose' },
    { offerId: HARDWARE, kind: 'finish', label: 'Hardware', choiceKey: null, choice: null },
  ];
  await sql`insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
    values (${l.tenant}::uuid, ${l.project}::uuid, ${l.sendId}::uuid, ${EDGE}::uuid, 'half_bullnose')`;
  await sql`
    insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
      verified_email, signature_path, approved_tz)
    values (${l.tenant}::uuid, ${l.project}::uuid, ${l.sendId}::uuid, ${l.versionId}::uuid, ${sql.json(items as never)},
      'Jo Hendricks', 'jo@example.com', ${`${l.tenant}/${l.project}/approvals/${randomUUID()}.png`},
      'America/New_York')`;
  await sql`delete from public.job where tenant_id = ${l.tenant}::uuid and payload ? 'selections'`;
}

const active = (page: Page) => page.locator('[data-client-state="active"]');
const approveButton = (page: Page) => tid(page, 'client-approve');
const selectionRow = (page: Page, label: RegExp) =>
  tid(page, 'client-selections').getByRole('button', { name: label });
const chooseButton = (page: Page) => page.locator('footer').getByRole('button');

async function openEdgeStep(page: Page, token: string) {
  await page.goto(`/c/${token}`);
  await expect(active(page)).toBeVisible();
  await selectionRow(page, /Countertop edge/).click();
  await expect(page.locator('[data-client-state="step"]')).toHaveAttribute('data-offer-id', EDGE);
}

// Verifies the profile email, types the printed name and signs the pad: Approve is then on once one item is chosen.
async function verifyAndSign(page: Page) {
  const card = tid(page, 'client-signature');
  await card.getByLabel('Your email').fill('jo@example.com');
  await card.getByRole('button', { name: 'Verify' }).click();
  await expect(card.getByTestId('client-verified')).toHaveText('Verified: j••••@example.com');
  await card.getByLabel('Printed name').fill('Jo Hendricks');
  const pad = card.getByTestId('client-signature-pad');
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 30, { steps: 5 });
  await page.mouse.move(box.x + 200, box.y + 50, { steps: 5 });
  await page.mouse.up();
  await expect(pad).toHaveAttribute('data-strokes', '1');
}

// The client chooses Half bullnose on the edge step, then comes back to the page (Back from the Hardware step).
async function chooseHalfBullnose(page: Page) {
  await selectionRow(page, /Countertop edge/).click();
  await page.getByRole('radio', { name: /Half bullnose/ }).check();
  await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
  await expect(tid(page, 'client-step-of')).toHaveText('2 of 2');
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(active(page)).toBeVisible();
}

const madeRenders: Company[] = [];
const jpeg = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#1f2a44' } }).jpeg().toBuffer();

export const cases: Case[] = [
  // S18 Client approval (phone).
  {
    screen: 'S18',
    row: 'Active link: normal',
    run: async ({ page }) => {
      const { token } = await clientLink();
      const res = await page.goto(`/c/${token}`);
      expect(res?.status()).toBe(200);
      await expect(active(page)).toBeVisible();
      await expect(tid(page, 'client-company')).toHaveText('WORTH PROPERTIES', { useInnerText: true });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hendricks kitchen');
      await expect(tid(page, 'client-version')).toHaveText(/^Version 3 · sent /);
      await expect(page.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
      await expect(tid(page, 'client-expiring')).toHaveCount(0);
      await expect(page.getByText('Connect to approve')).toHaveCount(0);
      await expect(tid(page, 'client-signature')).toBeVisible();
      await expect(approveButton(page)).toBeDisabled();
    },
  },
  {
    screen: 'S18',
    row: 'Expiring soon (7 days or less): banner "This link expires in n days."',
    run: async ({ page }) => {
      // 6 days 23 hours left is 7 whole days (rounded up): the banner shows; 8 days left shows none.
      const soon = await clientLink({ expiresIn: '6 days 23 hours' });
      await page.goto(`/c/${soon.token}`);
      await expect(tid(page, 'client-expiring')).toHaveText('This link expires in 7 days.');
      const later = await clientLink({ expiresIn: '8 days' });
      await page.goto(`/c/${later.token}`);
      await expect(active(page)).toBeVisible();
      await expect(tid(page, 'client-expiring')).toHaveCount(0);
    },
  },
  {
    screen: 'S18',
    row: 'Expired: "This link has expired. Ask [Company] to renew it." Contractor renews for 30 days',
    run: async ({ page, signInAs }) => {
      const l = await clientLink({ expiresIn: '-1 second' });
      await page.goto(`/c/${l.token}`);
      await expect(page.locator('[data-client-state="expired"]')).toBeVisible();
      await expect(page.getByText(EXPIRED)).toBeVisible();
      await expect(approveButton(page)).toHaveCount(0);
      await expect(tid(page, 'disclaimer')).toBeVisible();

      // The contractor (Send to client) renews it: 30 days from now, and the link opens again.
      const sender = await createMember({ tenantId: l.tenant, scope: 'all', listed: [] });
      await setPermissions(l.tenant, sender.membershipId, ['view_projects', 'edit_model', 'send_to_client'] as never);
      await signInAs(sender.email);
      const before = Date.now();
      const res = await page.request.post(`/api/share-links/${l.sendId}/renew`, { headers: appOriginHeaders() });
      expect(res.status()).toBe(200);
      const [row] = await harnessSql()<{ expires_at: Date }[]>`
        select expires_at from public.sent_package where id = ${l.sendId}::uuid`;
      expect(row!.expires_at.getTime()).toBeGreaterThan(before + 30 * DAY_MS - 60_000);
      expect(row!.expires_at.getTime()).toBeLessThan(Date.now() + 30 * DAY_MS + 60_000);
      await page.context().clearCookies();
      await page.goto(`/c/${l.token}`);
      await expect(active(page)).toBeVisible();
    },
  },
  {
    screen: 'S18',
    row: 'Not verified: signature pad locked',
    run: async ({ page }) => {
      const { token } = await clientLink();
      await page.goto(`/c/${token}`);
      const card = tid(page, 'client-signature');
      const pad = card.getByTestId('client-signature-pad');
      await expect(pad).toHaveAttribute('data-locked', 'true');
      // A wrong email keeps it locked, and a stroke on it leaves nothing.
      await card.getByLabel('Your email').fill('jo@exampel.com');
      await card.getByRole('button', { name: 'Verify' }).click();
      await expect(card.getByRole('alert')).toHaveText("That email doesn't match our records. Contact Worth Properties.");
      await expect(pad).toHaveAttribute('data-locked', 'true');
      const box = (await pad.boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 40);
      await page.mouse.down();
      await page.mouse.move(box.x + 120, box.y + 30, { steps: 5 });
      await page.mouse.up();
      await expect(pad).toHaveAttribute('data-strokes', '0');
      await expect(approveButton(page)).toBeDisabled();
      // The profile email (any case) unlocks it.
      await card.getByLabel('Your email').fill('JO@example.com');
      await card.getByRole('button', { name: 'Verify' }).click();
      await expect(pad).toHaveAttribute('data-locked', 'false');
    },
  },
  {
    screen: 'S18',
    row: 'Approved: read-only; signer, date, approved options and still-open items; Approve hidden; PDF available',
    run: async ({ page }) => {
      const l = await clientLink();
      await approved(l);
      await page.goto(`/c/${l.token}`);
      const card = tid(page, 'client-approved');
      await expect(card.getByRole('heading', { name: 'Approved' })).toBeVisible();
      await expect(card).toContainText(/Signed by Jo Hendricks · \w{3} \d{1,2}, \d{4}/);
      await expect(card.getByTestId('client-approved-item')).toHaveText('Countertop edgeHalf bullnose');
      await expect(card.getByTestId('client-approved-open')).toHaveText('Still open: Hardware');
      await expect(approveButton(page)).toHaveCount(0);
      await expect(tid(page, 'client-signature')).toHaveCount(0);
      await expect(card.getByTestId('client-selections-pdf')).toHaveText('Download selections PDF');
    },
  },
  {
    screen: 'S18',
    row: 'New version sent: the link shows the new version for a new signature; the earlier approval stays on record',
    run: async ({ page }) => {
      const first = await clientLink();
      await approved(first);
      const second = await clientLink({ at: first, versionNo: 4 });
      await page.goto(`/c/${second.token}`);
      await expect(tid(page, 'client-version')).toHaveText(/^Version 4 · sent /);
      await expect(tid(page, 'client-earlier-approval')).toHaveText(
        /^You approved an earlier version on .+\. This version needs a new signature\.$/,
      );
      await expect(tid(page, 'client-signature')).toBeVisible();
      await expect(approveButton(page)).toBeVisible();
      await expect(tid(page, 'client-approved')).toHaveCount(0);
      // The earlier approval is still on record, and its link still shows it.
      const sets = await harnessSql()<{ sent_package_id: string }[]>`
        select sent_package_id from public.selection_set where project_id = ${first.project}::uuid`;
      expect(sets.map((s) => s.sent_package_id)).toEqual([first.sendId]);
      await page.goto(`/c/${first.token}`);
      await expect(tid(page, 'client-approved')).toContainText('Signed by Jo Hendricks · ');
    },
  },
  {
    screen: 'S18',
    row: 'Render outdated or hidden: hidden renders are removed until re-rendered',
    run: async ({ page }) => {
      const at = await company();
      madeRenders.push(at);
      const sql = harnessSql();
      const [v] = await sql<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
        values (${at.project}::uuid, ${at.tenant}::uuid, '{}'::jsonb, 1, true, 2, now()) returning id`;
      const [view] = await sql<{ id: string }[]>`
        insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
        values (${at.tenant}::uuid, ${at.project}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
        returning id`;
      const ids: Record<string, string> = {};
      let no = 0;
      for (const [code, status] of [
        ['K01', 'client_ready'],
        ['K02', 'outdated'],
        ['K03', 'hidden'],
      ] as const) {
        const id = randomUUID();
        ids[code] = id;
        const dir = `${at.tenant}/${at.project}/${id}`;
        await sql`
          insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
            camera_view_id, output_path, preview_path, thumb_path)
          values (${id}::uuid, ${at.tenant}::uuid, ${at.project}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', ${++no},
            ${status}, ${code}, ${view!.id}::uuid, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`})`;
        for (const [name, body] of [
          ['1600.jpg', await jpeg(1600, 1200)],
          ['400.jpg', await jpeg(400, 300)],
        ] as const) {
          const up = await adminDb().storage.from('renders').upload(`${dir}/${name}`, body, {
            contentType: 'image/jpeg',
            upsert: true,
          });
          if (up.error) throw up.error;
        }
      }
      const l = await clientLink({
        at,
        shared: {
          offers: [],
          renders: Object.values(ids).map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })),
        },
      });
      await page.goto(`/c/${l.token}`);
      const slides = tid(page, 'client-render-slide');
      // Only the client-ready render shows; the outdated and the hidden one are removed.
      await expect(slides).toHaveCount(1);
      await expect(slides.nth(0)).toHaveAttribute('data-render-id', ids.K01!);
      // Hidden too: no render card at all.
      await sql`update public.render set status = 'hidden' where id = ${ids.K01!}::uuid`;
      await page.reload();
      await expect(active(page)).toBeVisible();
      await expect(tid(page, 'client-renders')).toHaveCount(0);
      // Re-rendered (client-ready again), it is back.
      await sql`update public.render set status = 'client_ready' where id = ${ids.K02!}::uuid`;
      await page.reload();
      await expect(tid(page, 'client-render-slide')).toHaveCount(1);
      await expect(tid(page, 'client-render-slide').nth(0)).toHaveAttribute('data-render-id', ids.K02!);
      for (const m of madeRenders.splice(0)) {
        const rows = await sql<{ name: string }[]>`
          select name from storage.objects where bucket_id = 'renders' and name like ${`${m.tenant}/${m.project}/%`}`;
        if (rows.length > 0) await adminDb().storage.from('renders').remove(rows.map((r) => r.name));
      }
    },
  },
  {
    screen: 'S18',
    row: 'Loading',
    noWorker: true,
    run: async ({ page }) => {
      // The page is read on the server and arrives whole (no blank screen). The client's wait is the approval
      // being recorded: Approve reads "Approving…" and is off until the answer comes.
      const l = await clientLink();
      await page.goto(`/c/${l.token}`);
      await verifyAndSign(page);
      await chooseHalfBullnose(page);
      await expect(approveButton(page)).toBeEnabled();
      const release = await hold(page, `**/api/c/${l.token}/approve`);
      await approveButton(page).click();
      await expect(approveButton(page)).toHaveText('Approving…');
      await expect(approveButton(page)).toBeDisabled();
      release();
      await expect(tid(page, 'client-approved').getByRole('heading', { name: 'Approved' })).toBeVisible();
    },
  },
  {
    screen: 'S18',
    row: 'Error',
    noWorker: true,
    run: async ({ page }) => {
      // Approve answered 500: the message says to try again and Approve stays; the next press records it.
      const l = await clientLink();
      await page.goto(`/c/${l.token}`);
      await verifyAndSign(page);
      await chooseHalfBullnose(page);
      await page.route(`**/api/c/${l.token}/approve`, (r) => r.fulfill(refuse(500, 'internal')));
      await approveButton(page).click();
      await expect(tid(page, 'client-approve-error')).toHaveText("Couldn't record your approval. Try again.");
      await expect(approveButton(page)).toBeEnabled();
      await page.unroute(`**/api/c/${l.token}/approve`);
      await approveButton(page).click();
      await expect(tid(page, 'client-approved').getByRole('heading', { name: 'Approved' })).toBeVisible();
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.selection_set where sent_package_id = ${l.sendId}::uuid`;
      expect(n!.n).toBe(1);
    },
  },
  {
    screen: 'S18',
    row: 'Offline ("Connect to approve")',
    run: async ({ page, context }) => {
      const l = await clientLink();
      await page.goto(`/c/${l.token}`);
      await verifyAndSign(page);
      await chooseHalfBullnose(page);
      await expect(approveButton(page)).toBeEnabled();
      await context.setOffline(true);
      await expect(page.getByText('Connect to approve')).toBeVisible();
      await expect(approveButton(page)).toBeDisabled();
      await context.setOffline(false);
      await expect(page.getByText('Connect to approve')).toHaveCount(0);
      await expect(approveButton(page)).toBeEnabled();
    },
  },

  // S18b Client edge choice (phone).
  {
    screen: 'S18b',
    row: 'loading',
    noWorker: true,
    run: async ({ page }) => {
      // The step opens from the page already read (no load of its own); while Choose saves, it is off.
      const l = await clientLink();
      await openEdgeStep(page, l.token);
      await page.getByRole('radio', { name: /Half bullnose/ }).check();
      const release = await hold(page, `**/api/c/${l.token}/selections`);
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(chooseButton(page)).toBeDisabled();
      release();
      await expect(tid(page, 'client-step-of')).toHaveText('2 of 2');
    },
  },
  {
    screen: 'S18b',
    row: 'chosen (check on the chosen row, button reads "Chosen")',
    run: async ({ page }) => {
      const l = await clientLink();
      await openEdgeStep(page, l.token);
      await expect(tid(page, 'client-chosen-check')).toHaveCount(0);
      await page.getByRole('radio', { name: /Half bullnose/ }).check();
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(tid(page, 'client-step-of')).toHaveText('2 of 2');
      await page.getByRole('button', { name: 'Back' }).click();
      await expect(tid(page, 'client-step-of')).toHaveText('1 of 2');
      const row = page.locator('label', { has: page.getByRole('radio', { name: /Half bullnose/ }) });
      await expect(row.getByTestId('client-chosen-check')).toBeVisible();
      await expect(tid(page, 'client-chosen-check')).toHaveCount(1);
      await expect(page.getByRole('radio', { name: /Half bullnose/ })).toBeChecked();
      await expect(chooseButton(page)).toHaveText('Chosen');
      // Still so after a reload.
      await page.reload();
      await selectionRow(page, /Countertop edge/).click();
      await expect(chooseButton(page)).toHaveText('Chosen');
      await expect(tid(page, 'client-chosen-check')).toHaveCount(1);
    },
  },
  {
    screen: 'S18b',
    row: 'locked after S18 approval (read-only)',
    run: async ({ page }) => {
      const l = await clientLink();
      await approved(l);
      await openEdgeStep(page, l.token);
      await expect(page.getByText('This design is approved. Choices can no longer change.')).toBeVisible();
      for (const name of [/Eased/, /Half bullnose/]) await expect(page.getByRole('radio', { name })).toBeDisabled();
      await expect(page.getByRole('radio', { name: /Half bullnose/ })).toBeChecked();
      await expect(page.locator('footer').getByRole('button')).toHaveCount(0);
      // The server refuses a change too.
      const res = await page.request.post(`/api/c/${l.token}/selections`, {
        headers: appOriginHeaders(),
        data: { offerId: EDGE, choice: 'eased' },
      });
      expect(res.status()).toBe(409);
    },
  },
  {
    screen: 'S18b',
    row: 'expired link',
    run: async ({ page }) => {
      // The link runs out while the step is open: Choose saves nothing; opened again, the page says it expired.
      const l = await clientLink();
      await openEdgeStep(page, l.token);
      await harnessSql()`update public.sent_package set created_at = now() - interval '31 days',
        expires_at = now() - interval '1 second' where id = ${l.sendId}::uuid`;
      await page.getByRole('radio', { name: /Half bullnose/ }).check();
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(page.getByText(CHOICE_FAILED)).toBeVisible();
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.selection where sent_package_id = ${l.sendId}::uuid`;
      expect(n!.n).toBe(0);
      await page.reload();
      await expect(page.getByText(EXPIRED)).toBeVisible();
      await expect(page.locator('[data-client-state="step"]')).toHaveCount(0);
    },
  },
  {
    screen: 'S18b',
    row: 'error',
    noWorker: true,
    run: async ({ page }) => {
      const l = await clientLink();
      await openEdgeStep(page, l.token);
      await page.route(`**/api/c/${l.token}/selections`, (r) => r.fulfill(refuse(500, 'internal')));
      await page.getByRole('radio', { name: /Half bullnose/ }).check();
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(page.getByText(CHOICE_FAILED)).toBeVisible();
      await expect(tid(page, 'client-step-of')).toHaveText('1 of 2');
      // Choose again once the server answers: saved, and on to the next step.
      await page.unroute(`**/api/c/${l.token}/selections`);
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(tid(page, 'client-step-of')).toHaveText('2 of 2');
    },
  },
  {
    screen: 'S18b',
    row: 'offline',
    run: async ({ page, context }) => {
      const l = await clientLink();
      await openEdgeStep(page, l.token);
      await page.getByRole('radio', { name: /Half bullnose/ }).check();
      await context.setOffline(true);
      await expect(page.getByText('Offline. Connect to save your choice.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Choose Half bullnose' })).toBeDisabled();
      await context.setOffline(false);
      await expect(page.getByText('Offline. Connect to save your choice.')).toHaveCount(0);
      await page.getByRole('button', { name: 'Choose Half bullnose' }).click();
      await expect(tid(page, 'client-step-of')).toHaveText('2 of 2');
    },
  },
];
