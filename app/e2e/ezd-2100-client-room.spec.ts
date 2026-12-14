// EZD-2100 (11 Budgets download size, client link 200 KB; Q-0814; CLAUDE.md rule 11).
// AC-EZD-2100-2: "js-size:client-link measures at most 192,000 bytes" (the budget stays 200,000; that it is not raised
// is proved in scripts/perf/__tests__/client-link-room.test.mjs). R1 measures the row's own page (/c/not-a-token) as
// the perf check does, and R2 a live link's page, which is what a client downloads.
// AC-EZD-2100-1: "moving code that is not needed to show the first screen out of the first load (loaded on first
// use)": the Plans tab (R3) and the selections choice step (R4) ask for their script only when they are opened.
// AC-EZD-2100-3: "a part moved out of the first load shows a loading state and Retry when it cannot load": R3 and R4
// hold the part's script, see Loading…, fail it, see "Couldn't load this page." with Try again, then let it through.
// The existing client page tests (client-page, client-plans and the other client-*.spec.ts) are unchanged.
// AC-EZD-2100-4 (the gate passes): the gate's e2e stage runs this file; R1 measures the row whose size check
// (perf-check.spec.ts EZD-017 T1, js-size:client-link) failed on the runner, with the room the criterion asks for.
// The send is written through the service-role harness: sheets shared with their images still being prepared, and
// one selections offer. No live service.
import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { newClientToken } from '../src/server/sends/token';
import {
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';

// AC-EZD-2100-2: "at most 192,000 bytes ... (the same 4% margin EZD-2080 left on the editor)".
const CLIENT_ROOM_LIMIT = 192_000;
const SIGNED_OUT = { cookies: [], origins: [] };

async function clientLink(): Promise<string> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  const { token, hash } = newClientToken();
  const offers = [
    {
      offerId: randomUUID(),
      kind: 'finish',
      label: 'Cabinet',
      choices: [
        { key: 'shaker_midnight', label: 'Shaker Midnight', brand: 'Acme', finish: 'Midnight' },
        { key: 'shaker_white', label: 'Shaker White', brand: 'Acme', finish: 'White' },
      ],
    },
  ];
  const [pkg] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, sheet_set_kind, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days', 'permit', ${sql.json({ offers } as never)}) returning id`;
  // The sheet images are queued far ahead, so no runner takes the job and the tab reads "Preparing sheets…".
  await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (${tenant}::uuid, ${project}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: pkg!.id })},
      'queued', 5, now() + interval '1 day')`;
  return token;
}

const isChunk = (url: string) => /\/_next\/static\/chunks\/[^?]+\.js(\?|$)/.test(url);

/**
 * Opens the link, waits for the first screen, then holds every script the page asks for from here on: a part's code
 * that was not in the first load. `held` are those requests; failHeld() fails them and later ones; release() lets
 * later ones through.
 */
async function openHoldingLateScripts(page: Page, token: string) {
  const first = new Set<string>();
  page.on('request', (r) => {
    if (isChunk(r.url())) first.add(r.url());
  });
  await page.goto(`/c/${token}`);
  await expect(page.locator('[data-client-state="active"]')).toBeVisible();
  await expect(page.getByTestId('client-selections')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const firstLoad = new Set(first);
  const held: Route[] = [];
  let mode: 'hold' | 'fail' | 'open' = 'hold';
  await page.route(
    (url) => isChunk(url.href) && !firstLoad.has(url.href),
    async (route) => {
      if (mode === 'open') await route.continue();
      else if (mode === 'fail') await route.abort('failed');
      else held.push(route);
    },
  );
  return {
    held,
    // Fails the held scripts and any the part still asks for (a part can be more than one file).
    failHeld: async () => {
      mode = 'fail';
      for (const r of held.splice(0)) await r.abort('failed');
    },
    release: async () => {
      mode = 'open';
      for (const r of held.splice(0)) await r.continue();
    },
  };
}

test.describe('EZD-2100 client link download room', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-2100 R1 AC-EZD-2100-2 the client link row downloads at most 192,000 compressed bytes', async ({
    browser,
  }) => {
    const r = await signedInJsSize(browser, SIGNED_OUT, '/c/not-a-token');
    expect('value' in r ? r.value : JSON.stringify(r)).toBeLessThanOrEqual(CLIENT_ROOM_LIMIT);
  });

  test('EZD-2100 R2 AC-EZD-2100-2 a live link downloads at most 192,000 compressed bytes before any input', async ({
    browser,
  }) => {
    const token = await clientLink();
    const r = await signedInJsSize(browser, SIGNED_OUT, `/c/${token}`);
    expect('value' in r ? r.value : JSON.stringify(r)).toBeLessThanOrEqual(CLIENT_ROOM_LIMIT);
  });

  test('EZD-2100 R3 AC-EZD-2100-1 AC-EZD-2100-3 the Plans tab is downloaded when it is opened, with Loading… and Try again', async ({
    page,
  }) => {
    const token = await clientLink();
    const late = await openHoldingLateScripts(page, token);
    // Nothing of the tab was asked for with the page.
    expect(late.held).toHaveLength(0);

    await page.getByRole('tab', { name: 'Plans' }).click();
    await expect(page.getByRole('tab', { name: 'Plans' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('client-part-loading')).toHaveText('Loading…');
    await expect.poll(() => late.held.length).toBeGreaterThan(0);

    await late.failHeld();
    const failed = page.getByTestId('client-part-failed');
    await expect(failed).toHaveAttribute('role', 'alert');
    await expect(failed).toContainText("Couldn't load this page.");

    await late.release();
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('client-plans-preparing')).toHaveText('Preparing sheets…');
    await expect(page.getByTestId('client-part-failed')).toHaveCount(0);
  });

  test('EZD-2100 R4 AC-EZD-2100-1 AC-EZD-2100-3 the choice step is downloaded when a selection is opened, with Loading… and Try again', async ({
    page,
  }) => {
    const token = await clientLink();
    const late = await openHoldingLateScripts(page, token);
    expect(late.held).toHaveLength(0);

    await page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ }).click();
    await expect(page.getByTestId('client-part-loading')).toHaveText('Loading…');
    await expect.poll(() => late.held.length).toBeGreaterThan(0);

    await late.failHeld();
    const failed = page.getByTestId('client-part-failed');
    await expect(failed).toContainText("Couldn't load this page.");

    await late.release();
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('client-step-of')).toHaveText('1 of 1');
    await page.getByRole('radio', { name: /Shaker White/ }).check();
    await page.getByRole('button', { name: 'Choose Shaker White' }).click();
    await expect(page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ })).toHaveText(
      /Cabinet\s*Shaker White/,
    );
  });
});
