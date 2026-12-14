// EZD-2157 (AC-EZD-2157-1, -3, -4; hand-test 2026-12-13). Untagged, so desktop 1600 x 1000. Every test makes its own
// company (never tenant 1). Expected values: AC-EZD-2157-1 (the first screen shows the cards and counts with no
// /api/projects or /api/projects/counts request from the browser on first load); AC-EZD-2157-3 (scrolling still
// loads later pages through the client loader; a filter or search change still reloads the list); AC-EZD-2157-4
// (a user sees only their own company's projects); 48 per page (PROJECT_PAGE_SIZE); fixture S
// (app/test-harness/projects-fixture.ts) and its counts (EZD-117a D1: 6, 2, 1, 1, 1, 1, 0, 1); seedGenerated
// (status by (i - 1) % 5, so 200 projects are 40 of each status).
// AC-EZD-2157-5 (the Projects route stays within its download budget; no budget is raised): 11 Budgets Download
// size, `download.projects-settings` 300,000 bytes (Q-0586, Josh 2026-11-05), gzip level 6 (Q-0071 (a)). The
// cards now come inside the page's HTML, so the test counts the HTML of a full first page (48 cards) on top of
// the page's JavaScript and CSS. The budget row itself is held by first-load.kept-checks.test.ts.
// AC-EZD-2157-6 ("The gate passes") is the gate itself, `node scripts/check.mjs`: its e2e stage runs this spec and
// its unit stage the ticket's Vitest files (first-load.kept-checks.test.ts shows the gate takes them).
import { gzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS, seedGenerated } from '../test-harness/projects-fixture';

async function member(tenant: string, permissions: string[]) {
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, permissions as never);
  return m;
}

// Every request for the list or the counts (not a project's own routes), with its query.
function listRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/projects' || u.pathname === '/api/projects/counts') {
      urls.push(u.pathname + u.search);
    }
  });
  return urls;
}

const cardsIn = (html: string) => html.match(/data-testid="project-card"/g) ?? [];

test.describe('EZD-2157 Projects reads its first page and counts on the server', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2157-1 200 projects: the first 48 cards and the counts are in the page the server sends, and the browser asks for neither', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    await seedGenerated(tenant, 200);
    const m = await member(tenant, ['view_projects']);
    await signInAs(m.email);
    const urls = listRequests(page);
    const response = await page.goto('/');
    await expect(page.getByTestId('project-card')).toHaveCount(48);
    // No list or counts request was made before the first cards showed.
    expect(urls).toEqual([]);
    await expect(page.getByTestId('projects-tab-count')).toHaveText([
      '200',
      '40',
      '40',
      '40',
      '40',
      '40',
      '0',
      '0',
    ]);
    // The newest first (Last edited): seedGenerated's project 1 is the most recently edited.
    await expect(page.getByTestId('project-card-name').first()).toHaveText('gen 1');
    // The cards are in the server's HTML, not drawn after a request.
    const html = (await response?.text()) ?? '';
    expect(cardsIn(html)).toHaveLength(48);
    await expect(page.getByTestId('projects-grid')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('projects-skeleton')).toHaveCount(0);
    // Still none once the page has settled.
    await page.waitForLoadState('networkidle');
    expect(urls).toEqual([]);
  });

  test('AC-EZD-2157-5 a full first page (48 cards in the HTML) keeps the Projects page within 300,000 compressed bytes', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120000);
    const tenant = await createTenant();
    await seedGenerated(tenant, 200);
    const m = await member(tenant, ['view_projects']);
    await signInAs(m.email);
    const response = await page.goto('/');
    await expect(page.getByTestId('project-card')).toHaveCount(48);
    const body = await response?.body();
    expect(body).toBeDefined();
    expect(cardsIn(body!.toString('utf8'))).toHaveLength(48);
    const htmlBytes = gzipSync(body!, { level: 6 }).length;
    const size = await signedInJsSize(browser, await page.context().storageState(), '/');
    expect('error' in size).toBe(false);
    const scriptBytes = 'value' in size ? size.value : Infinity;
    expect(scriptBytes).toBeGreaterThan(0);
    console.log(`EZD-2157 Projects page: ${scriptBytes} JavaScript and CSS + ${htmlBytes} HTML bytes`);
    expect(scriptBytes + htmlBytes).toBeLessThanOrEqual(300000);
  });

  test('AC-EZD-2157-3 scrolling loads the next pages through /api/projects, and a tab, a sort and a search each reload the list', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120000);
    const tenant = await createTenant();
    await seedGenerated(tenant, 100);
    const m = await member(tenant, ['view_projects']);
    await signInAs(m.email);
    const urls = listRequests(page);
    await page.goto('/');
    const cards = page.getByTestId('project-card');
    const more = page.getByTestId('projects-more');
    await expect(cards).toHaveCount(48);
    expect(urls).toEqual([]);

    await more.scrollIntoViewIfNeeded();
    await expect(cards).toHaveCount(96);
    await expect(more).toHaveAttribute('data-more-state', 'idle');
    await more.scrollIntoViewIfNeeded();
    await expect(cards).toHaveCount(100);
    await expect(more).toHaveCount(0);
    expect(urls).toHaveLength(2);
    for (const u of urls) expect(u).toMatch(/^\/api\/projects\?status=all&sort=edited&after=[\w-]+$/);

    // A tab: one page request, the counts unchanged (20 drafts of 100).
    await page.getByTestId('projects-tab-draft').click();
    await expect(cards).toHaveCount(20);
    expect(urls.slice(2)).toEqual(['/api/projects?status=draft&sort=edited']);

    // A sort: one page request.
    await page.getByTestId('projects-sort').click();
    await page.getByTestId('projects-sort-name').click();
    await expect(cards).toHaveCount(20);
    await expect.poll(() => urls.slice(3)).toEqual(['/api/projects?status=draft&sort=name']);

    // A search: the page and the counts follow it ("gen 100" is in_build, so no draft matches).
    await page.getByTestId('projects-search').fill('gen 100');
    await expect(page.getByTestId('projects-no-match')).toBeVisible();
    await expect(page.getByTestId('projects-tab-count').first()).toHaveText('1');
    expect([...urls.slice(4)].sort()).toEqual([
      '/api/projects/counts?q=gen%20100',
      '/api/projects?status=draft&sort=name&q=gen%20100',
    ]);
  });

  test('AC-EZD-2157-4 two companies: the page the server sends holds only the signed-in company projects and counts', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    await seedFixtureS(tenant);
    const other = await createTenant();
    const otherIds = await createProjects(other, 2);
    const names = await harnessSql()<{ name: string }[]>`
      select name from public.project where tenant_id = ${other}::uuid`;
    expect(names).toHaveLength(2);
    const m = await member(tenant, ['view_projects']);
    await signInAs(m.email);
    const urls = listRequests(page);
    const response = await page.goto('/');
    await expect(page.getByTestId('project-card')).toHaveCount(6);
    await expect(page.getByTestId('projects-tab-count')).toHaveText([
      '6',
      '2',
      '1',
      '1',
      '1',
      '1',
      '0',
      '1',
    ]);
    const html = (await response?.text()) ?? '';
    expect(cardsIn(html)).toHaveLength(6);
    for (const id of otherIds) expect(html).not.toContain(id);
    for (const { name } of names) expect(html).not.toContain(name);
    expect(urls).toEqual([]);
  });

  test('AC-EZD-2157-4 without View projects the page the server sends holds no project', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await member(tenant, ['check_off_tasks']);
    await signInAs(m.email);
    const urls = listRequests(page);
    const response = await page.goto('/');
    await expect(page.getByTestId('no-access')).toBeVisible();
    const html = (await response?.text()) ?? '';
    expect(cardsIn(html)).toHaveLength(0);
    for (const id of Object.values(ids)) expect(html).not.toContain(id);
    expect(html).not.toContain('Alpha');
    expect(urls).toEqual([]);
  });

  test('Back to Projects shows the list at once and then reads it again: a project made meanwhile shows', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const m = await member(tenant, ['view_projects']);
    await signInAs(m.email);
    await page.goto('/');
    const cards = page.getByTestId('project-card');
    await expect(cards).toHaveCount(6);
    await page.locator(`[data-testid="project-card"][data-project-id="${ids.P1}"]`).click();
    await page.waitForURL(`**/projects/${ids.P1}`);
    await createProjects(tenant, 1);
    await page.goBack();
    await page.waitForURL((url) => url.pathname === '/');
    await expect(cards).toHaveCount(7);
    await expect(page.getByTestId('projects-tab-count').first()).toHaveText('7');
  });
});
