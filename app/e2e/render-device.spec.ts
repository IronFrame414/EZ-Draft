// EZD-1105 (AC-EZD-1105-1 "In the browser test the path tracer runs a few samples at a 64 px test size through a test
// hook, draws a non-blank canvas, makes no request to a render provider and saves a render record at cost 0, and Cancel
// stops it."; AC-EZD-1105-3 "the path tracer code is absent from every bundle until the link is pressed."; 13b R30;
// vault/build/assumptions/EZD-1105.md Settled "Numbers for tests": "'Non-blank' = the canvas has more than one distinct
// pixel value ... No provider request: the network guard plus a check on render-generate API calls"). Untagged, so
// desktop 1600 x 1000 in Chromium. Each test has its own company with fixture S (P1), a 12'-0" x 10'-0" kitchen to
// trace, the stub image model on Photoreal at $0.14 and a $50.00 allowance, so a charge would show. The test hook
// (window.__ezdraftPathTracer, read only with the editor's dev hooks on) sets 64 px and the pass count.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { baseObjects, roomValue } from '../src/editor/tools/test-utils/fixtures';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const ROOM_ID = '44444444-4444-4444-8444-444444444444';
// A literal three-gpu-pathtracer's WebGLPathTracer carries (its deprecation warning), which minifying keeps.
const TRACER_MARK = 'WebGLPathTracer: This class has been deprecated';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  await sql`insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd, last_refilled_at)
    values (${tenant}::uuid, 50.00, 50.00, 50.00, now() - interval '3 days')`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'run_photoreal_renders'] as never);
  const model = baseObjects();
  model.set(
    ROOM_ID,
    roomValue(
      [
        { x: 0, y: 0 },
        { x: 144, y: 0 },
        { x: 144, y: 120 },
        { x: 0, y: 120 },
      ],
      'Kitchen',
      null,
    ),
  );
  for (const [id, v] of model) {
    await sql`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${ids.P1!}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${sql.json(v.data as never)},
        ${v.schemaVersion}, 1, ${m.appUserId}::uuid, false)`;
  }
  return { tenant, projectId: ids.P1!, email: m.email };
}

/** Every script the page loads, with its text, from now on. */
function collectScripts(page: Page) {
  const scripts: { url: string; text: Promise<string> }[] = [];
  page.on('response', (r) => {
    if (r.request().resourceType() === 'script' || /\.js(\?|$)/.test(r.url()))
      scripts.push({ url: r.url(), text: r.text().catch(() => '') });
  });
  return async () => Promise.all(scripts.map(async (s) => ({ url: s.url, text: await s.text })));
}

async function openModelAngle(page: Page, c: { projectId: string }, passes = 3) {
  await page.addInitScript((n) => {
    (window as unknown as { __ezdraftPathTracer: object }).__ezdraftPathTracer = {
      size: 64,
      passes: n,
    };
  }, passes);
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${c.projectId}?render=ai`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await tab(page, 'Render').click();
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
  // No angle yet: the Quality cards and the link wait for one.
  await tid(page, 'render-model-view').click();
  const use = tid(page, 'render-use-angle');
  await expect(use).toBeEnabled({ timeout: 30_000 });
  await use.click();
  // EZD-3145: a model angle is a bundle render; its Quality is Preview and Final, Render on this device under it.
  await expect(tid(page, 'render-quality-final')).toBeVisible({ timeout: 15_000 });
}

/** The traced canvas's distinct RGBA values (AC-1 "non-blank": more than one). */
const distinctPixels = (page: Page) =>
  tid(page, 'render-device-canvas').evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext('2d');
    if (g === null || c.width === 0 || c.height === 0) return 0;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4)
      seen.add(((d[i]! << 24) | (d[i + 1]! << 16) | (d[i + 2]! << 8) | d[i + 3]!) >>> 0);
    return seen.size;
  });

test.describe('EZD-1105 Browser path tracer', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1105-1 and -3: the tracer loads on the press, traces a non-blank 64 px canvas and saves a $0 Photoreal render with no provider request', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const c = await company();
    await signInAs(c.email);
    const scripts = collectScripts(page);
    const requests: { method: string; url: string }[] = [];
    page.on('request', (r) => requests.push({ method: r.method(), url: r.url() }));
    await openModelAngle(page, c);

    // AC-3: until the press, no script the page loaded holds the path tracer.
    const link = tid(page, 'render-device-link');
    await expect(link).toHaveText('Render on this device (free)');
    await expect(link).toBeEnabled();
    const before = await scripts();
    expect(before.length).toBeGreaterThan(0);
    expect(before.filter((s) => s.text.includes(TRACER_MARK)).map((s) => s.url)).toEqual([]);

    await link.click();
    await expect(tid(page, 'render-device-saved')).toHaveText(
      /^Saved as Render \d+ · needs review$/,
      {
        timeout: 180_000,
      },
    );
    // AC-3: the press loaded it.
    const after = await scripts();
    expect(after.some((s) => s.text.includes(TRACER_MARK))).toBe(true);

    // A non-blank canvas at the 64 px test size (the angle's aspect).
    const size = await tid(page, 'render-device-canvas').evaluate((el: HTMLCanvasElement) => [
      el.width,
      el.height,
    ]);
    expect(Math.max(size[0]!, size[1]!)).toBe(64);
    expect(await distinctPixels(page)).toBeGreaterThan(1);

    // No provider request and no Generate: only the device route, and nothing leaves this app and its storage.
    const origin = new URL(page.url()).origin;
    expect(
      requests.filter((r) => r.method === 'POST' && /\/api\/projects\/[^/]+\/renders$/.test(r.url)),
    ).toEqual([]);
    expect(requests.filter((r) => /\/renders\/device$/.test(r.url)).length).toBe(2);
    const hosts = new Set(requests.map((r) => new URL(r.url).hostname));
    for (const h of hosts)
      expect(['127.0.0.1', 'localhost', new URL(origin).hostname]).toContain(h);

    // The render record: Photoreal at $0.00, Needs review, no job, nothing drawn from the allowance.
    const rows = await harnessSql()<
      {
        tier: string;
        status: string;
        cost_usd: string;
        ran_on: string;
        job_id: string | null;
        source: string;
      }[]
    >`select tier, status, cost_usd::text, ran_on, job_id, inputs ->> 'source' as source
      from public.render where project_id = ${c.projectId}::uuid`;
    expect(rows).toEqual([
      {
        tier: 'photoreal',
        status: 'needs_review',
        cost_usd: '0.0000',
        ran_on: 'device',
        job_id: null,
        source: 'device',
      },
    ]);
    const [jobs] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where project_id = ${c.projectId}::uuid and kind = 'render'`;
    expect(jobs!.n).toBe(0);
    const [allowance] = await harnessSql()<{ balance_usd: string }[]>`
      select balance_usd::text from public.render_allowance where tenant_id = ${c.tenant}::uuid`;
    expect(allowance!.balance_usd).toBe('50.00');
  });

  test('AC-EZD-1105-1 Cancel stops the trace: the pass count stops and no render is saved', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const c = await company();
    await signInAs(c.email);
    // A pass count no test waits for.
    await openModelAngle(page, c, 5000);
    await tid(page, 'render-device-link').click();
    const progress = tid(page, 'render-device-progress');
    await expect(progress).toHaveText(/^Rendering on this device · [1-9]\d* of 5000 passes$/, {
      timeout: 180_000,
    });
    await expect(page.getByText('Keep this tab open until it finishes.')).toBeVisible();
    await tid(page, 'render-device-cancel').click();
    await expect(progress).toHaveCount(0);
    await expect(tid(page, 'render-device')).toHaveAttribute('data-device-state', 'idle');
    await expect(tid(page, 'render-device-link')).toBeEnabled();
    // Stopped: no row now, and none a moment later.
    await page.waitForTimeout(1_000);
    const rows = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${c.projectId}::uuid`;
    expect(rows[0]!.n).toBe(0);
    await expect(tid(page, 'render-device')).toHaveAttribute('data-device-state', 'idle');
  });

  test('leaving the Render tab stops the trace and discards it', async ({ page, signInAs }) => {
    test.setTimeout(240_000);
    const c = await company();
    await signInAs(c.email);
    await openModelAngle(page, c, 5000);
    await tid(page, 'render-device-link').click();
    await expect(tid(page, 'render-device-progress')).toHaveText(
      /^Rendering on this device · [1-9]\d* of 5000 passes$/,
      { timeout: 180_000 },
    );
    await tab(page, 'Plan').click();
    await expect(tid(page, 'render-device')).toHaveCount(0);
    await page.waitForTimeout(1_000);
    await tab(page, 'Render').click();
    await expect(tid(page, 'render-device')).toHaveAttribute('data-device-state', 'idle');
    await expect(tid(page, 'render-device-progress')).toHaveCount(0);
    const rows = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${c.projectId}::uuid`;
    expect(rows[0]!.n).toBe(0);
  });
});
