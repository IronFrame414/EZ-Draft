// EZD-1202 (AC-EZD-1202-1; S18 Layout, States; board S18Client; vault/build/assumptions/EZD-1202.md Settled rows).
// The signed-out client link page at the phone size of the board (390 x 844), in a Florida time zone. Each test
// makes its own company "Worth Properties" with project "Hendricks kitchen" and a client send written through the
// service-role harness (sent version 3, sent Sep 26). Expected text: board S18Client ("WORTH PROPERTIES",
// "Hendricks kitchen", "Design approval", "Version 3 · sent Sep 26"); S18 States and the wording row.
import { randomUUID } from 'node:crypto';
import { newClientToken } from '../src/server/sends/token';
import {
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  test,
} from '../test-harness/e2e/test';

const SEP_26 = '2026-09-26T16:00:00Z';

async function clientLink(opts: { expiresIn?: string; offers?: unknown[] } = {}): Promise<string> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 3, ${SEP_26}::timestamptz) returning id`;
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, created_at, expires_at, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      ${SEP_26}::timestamptz, now() + ${opts.expiresIn ?? '30 days'}::interval,
      ${opts.offers ? sql.json({ offers: opts.offers } as never) : null})`;
  return token;
}

test.describe('EZD-1202 client page', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1202-1 @smoke the page shows the sent version label and no cost data', async ({ page }) => {
    const token = await clientLink();
    const res = await page.goto(`/c/${token}`);
    expect(res?.status()).toBe(200);
    expect(res?.headers()['referrer-policy']).toBe('no-referrer');
    expect(res?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('[data-client-state="active"]')).toBeVisible();
    await expect(page.getByTestId('client-company')).toHaveText('WORTH PROPERTIES', { useInnerText: true });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hendricks kitchen');
    await expect(page.getByText('Design approval')).toBeVisible();
    await expect(page.getByTestId('client-version')).toHaveText('Version 3 · sent Sep 26');
    await expect(page.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('disclaimer')).toBeVisible();
    await expect(page.getByTestId('client-expiring')).toHaveCount(0);
    // No cost data: none in the text shown, and none in the page data the server sent (field names in the flight data).
    expect(await page.locator('body').innerText()).not.toMatch(/\$\s?\d|cost|price|markup/i);
    expect(await page.content()).not.toMatch(/unit_?cost|sell_?price|markup_?pct|internal_cost|cost_usd/i);
  });

  test('a link with one day left says "This link expires in 1 day."', async ({ page }) => {
    const token = await clientLink({ expiresIn: '5 hours' });
    await page.goto(`/c/${token}`);
    await expect(page.getByTestId('client-expiring')).toHaveText('This link expires in 1 day.');
  });

  test('offline, the page says "Connect to approve"', async ({ page, context }) => {
    const token = await clientLink();
    await page.goto(`/c/${token}`);
    await expect(page.locator('[data-client-state="active"]')).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText('Connect to approve')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Connect to approve')).toHaveCount(0);
  });

  test('an expired link names the company to ask', async ({ page }) => {
    const token = await clientLink();
    await harnessSql()`update public.sent_package set expires_at = now() - interval '1 second'
      where token_hash = encode(sha256(convert_to(${token}, 'UTF8')), 'hex')`;
    await page.goto(`/c/${token}`);
    await expect(page.getByText('This link has expired. Ask Worth Properties to renew it.')).toBeVisible();
    await expect(page.getByTestId('disclaimer')).toBeVisible();
  });

  test('a link that is no link opens signed out and says so', async ({ page }) => {
    const res = await page.goto('/c/not-a-token');
    expect(res?.url()).toContain('/c/not-a-token');
    await expect(page.getByText("This link isn't working. Ask your contractor for a new one.")).toBeVisible();
  });

  test('the menu offers Help: Contact Worth Properties', async ({ page }) => {
    const token = await clientLink();
    await page.goto(`/c/${token}`);
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByText('Contact Worth Properties')).toBeVisible();
  });

  // EZD-2126 (AC-EZD-2126-1; a11y audit 2026-12-11 A9): Escape and a press outside close the menu, and focus is back
  // on the menu button each time.
  test('AC-EZD-2126-1 the menu closes on Escape and on a press outside it, and focus returns to its button', async ({
    page,
  }) => {
    const token = await clientLink();
    await page.goto(`/c/${token}`);
    const button = page.getByRole('button', { name: 'Menu' });
    const menu = page.getByTestId('client-menu');

    await button.click();
    await expect(menu).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();

    await button.click();
    await expect(menu).toBeVisible();
    // A press inside the menu keeps it open.
    await page.getByText('Contact Worth Properties').click();
    await expect(menu).toBeVisible();
    await page.getByText('Design approval').click();
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
  });
});

// EZD-1208 (AC-EZD-1208-1; S18 Selections rows; S18b Header, Choose, Back; boards S18Client, S18bClientEdge;
// vault/build/assumptions/EZD-1208.md Settled rows). The send carries three offers (written as EZD-1215 will write
// them): Countertop edge (Eased, Half bullnose), Cabinet (two finishes), Hardware (one item).
test.describe('EZD-1208 selections', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const offers = () => [
    {
      offerId: randomUUID(),
      kind: 'edge_profile',
      label: 'Countertop edge',
      choices: [
        { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
        { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 412.5 },
      ],
    },
    {
      offerId: randomUUID(),
      kind: 'finish',
      label: 'Cabinet',
      choices: [
        { key: 'shaker_midnight', label: 'Shaker Midnight', brand: 'Acme', finish: 'Midnight' },
        { key: 'shaker_white', label: 'Shaker White', brand: 'Acme', finish: 'White' },
      ],
    },
    {
      offerId: randomUUID(),
      kind: 'finish',
      label: 'Hardware',
      choices: [{ key: 'pull', label: '5" pull', brand: 'Acme', finish: 'satin brass' }],
    },
  ];

  test('AC-EZD-1208-1 @smoke a chosen row shows the choice on the Selections card', async ({ page }) => {
    const token = await clientLink({ offers: offers() });
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-selections');
    await expect(card.getByRole('heading', { name: 'Selections' })).toBeVisible();
    await expect(card.getByText('Not all shown in render')).toBeVisible();
    const edgeRow = card.getByRole('button', { name: /Countertop edge/ });
    await expect(edgeRow).toHaveText(/Countertop edge\s*Choose/);
    await expect(card.getByText('5" pull')).toBeVisible();

    await edgeRow.click();
    await expect(page.getByText('Your kitchen selections')).toBeVisible();
    await expect(page.getByText('Worth Properties · Hendricks kitchen · Version 3')).toBeVisible();
    await expect(page.getByTestId('client-step-of')).toHaveText('1 of 3');
    await expect(page.getByRole('heading', { name: 'Choose your countertop edge' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose', exact: true })).toBeDisabled();
    await page.getByRole('radio', { name: /Half bullnose/ }).check();
    await page.getByRole('button', { name: 'Choose Half bullnose' }).click();

    // Choose goes to the next step.
    await expect(page.getByRole('heading', { name: 'Choose your cabinet' })).toBeVisible();
    await expect(page.getByTestId('client-step-of')).toHaveText('2 of 3');
    // Back discards a pick not confirmed with Choose.
    await page.getByRole('radio', { name: /Shaker White/ }).check();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('heading', { name: 'Choose your countertop edge' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /Half bullnose/ })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Chosen' })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();

    await expect(card.getByRole('button', { name: /Countertop edge/ })).toHaveText(/Countertop edge\s*Half bullnose/);
    await expect(card.getByRole('button', { name: /Cabinet/ })).toHaveText(/Cabinet\s*Choose/);
    // The choice is saved: it is still there after a reload.
    await page.reload();
    await expect(page.getByTestId('client-selections').getByRole('button', { name: /Countertop edge/ })).toHaveText(
      /Countertop edge\s*Half bullnose/,
    );
  });

  test('Choose on the last step returns to the page', async ({ page }) => {
    const token = await clientLink({ offers: offers().slice(1, 2) });
    await page.goto(`/c/${token}`);
    await page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ }).click();
    await expect(page.getByTestId('client-step-of')).toHaveText('1 of 1');
    await page.getByRole('radio', { name: /Shaker White/ }).check();
    await page.getByRole('button', { name: 'Choose Shaker White' }).click();
    await expect(page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ })).toHaveText(
      /Cabinet\s*Shaker White/,
    );
  });
});

// EZD-1209 (S18b Layout, Controls; board S18bClientEdge; vault/build/assumptions/EZD-1209.md Settled rows). The send
// freezes an edge offer for a top in the sent model: 154" × 25 1/2", back on the wall, 1 1/2" overhang, 3 cm Quartz;
// 205" exposed = about 17 linear ft; $25/LF → +$427.08 total.
test.describe('EZD-1209 edge choice', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function edgeLink(): Promise<string> {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const sql = harnessSql();
    await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
    await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
    await sql`select private.seed_edge_profiles(${tenant}::uuid)`;
    const [item] = await sql<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name) values (${tenant}::uuid, 'countertops', 'Quartz')
      returning id`;
    const pieceId = randomUUID();
    const edge = (kind: string, overhang: number) => ({
      kind,
      overhang,
      backsplashHeight: kind === 'wall' ? 4 : null,
      profileId: null,
    });
    const model = {
      objects: [
        {
          id: pieceId,
          type: 'countertop_piece',
          schema_version: 6,
          data: {
            geometry: { outline: [{ x: 0, y: 0 }, { x: 154, y: 0 }, { x: 154, y: 25.5 }, { x: 0, y: 25.5 }] },
            status: 'new',
            level: randomUUID(),
            attributes: {
              label: 'A',
              name: 'Sink wall',
              materialItemId: item!.id,
              thickness: 1.1811,
              edges: [edge('wall', 0), edge('exposed', 1.5), edge('exposed', 1.5), edge('exposed', 1.5)],
            },
          },
        },
      ],
    };
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, ${sql.json(model as never)}, 6, true, 3, ${SEP_26}::timestamptz)
      returning id`;
    const offers = [
      {
        offerId: randomUUID(),
        pieceId,
        kind: 'edge_profile',
        label: 'Countertop edge',
        choices: [
          { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
          { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 427.08 },
          { key: 'ogee', label: 'Ogee', priceDeltaTotal: 683.33 },
        ],
      },
    ];
    const { token, hash } = newClientToken();
    await sql`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, created_at, expires_at, shared)
      values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
        ${SEP_26}::timestamptz, now() + interval '30 days', ${sql.json({ offers } as never)})`;
    return token;
  }

  test('AC-EZD-1209-1 @smoke the edge step shows the section, the mini plan, and saves Half bullnose', async ({
    page,
  }) => {
    const token = await edgeLink();
    await page.goto(`/c/${token}`);
    await page.getByTestId('client-selections').getByRole('button', { name: /Countertop edge/ }).click();
    await expect(page.getByRole('heading', { name: 'Choose your countertop edge' })).toBeVisible();
    await expect(page.getByTestId('edge-material')).toHaveText('Quartz · 3 cm thick');
    await expect(page.getByTestId('edge-dim-thickness')).toHaveText('3 cm');
    await expect(page.getByTestId('edge-dim-overhang')).toHaveText('1 1/2"');
    await expect(page.getByTestId('edge-section-name')).toHaveText('Eased');
    await expect(page.getByText('Applies to the blue edges: about 17 linear ft.')).toBeVisible();
    await expect(page.getByTestId('edge-render-note')).toHaveText(
      'Your renderings show a square edge. The edge you pick is listed beside each rendering. Choosing is not approval; you sign on the last step.',
    );
    await expect(page.getByRole('radio', { name: /Half bullnose/ }).locator('..')).toContainText('+$427.08 total');

    // The card follows the pick.
    await page.getByRole('radio', { name: /Half bullnose/ }).check();
    await expect(page.getByTestId('edge-section-name')).toHaveText('Half bullnose');
    await expect(page.getByText('Rounded top, flat underside')).toBeVisible();
    await page.getByRole('button', { name: 'Choose Half bullnose' }).click();

    await expect(page.getByTestId('client-selections').getByRole('button', { name: /Countertop edge/ })).toHaveText(
      /Countertop edge\s*Half bullnose/,
    );
  });
});
