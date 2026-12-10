// EZD-1104b (AC-EZD-1104b-1 "The stub worker started in the test claims a job and uploads the test image."; phase-11
// EZD-1104b; vault/build/assumptions/EZD-1104b.md Settled "Where AC-EZD-1104b-1 runs": an API-only spec, no page
// checks; the worker program runs as a child process against the test app server on localhost with a token made by the
// spec's own owner, then the spec checks the render row and the stored image). Untagged, so desktop only.
// Order matters (EZD-1104a routing): the worker connects and sends its first heartbeat before the render is queued,
// so the render waits for the worker (run_after = now + the Defaults timeout) and the cloud runner leaves it alone.
// The worker's next heartbeat (30 s) claims it. The child runs under the network guard (CLAUDE.md rule 5) with a
// temporary home folder, so the key file never touches the real one. No import.meta or __dirname (L-017): paths are
// from the app folder, Playwright's working directory.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import {
  adminDb,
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

const WORKER_CLI = path.resolve('..', 'worker', 'src', 'cli.ts');
const NET_GUARD = path.resolve('test-harness', 'net-guard', 'preload.mjs');
const TEST_IMAGE = path.resolve('..', 'worker', 'src', 'fixtures', 'test-image.png');

type Run = { child: ChildProcess; out: () => string; exit: Promise<number | null> };

function startWorker(home: string, args: string[]): Run {
  const child = spawn(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', NET_GUARD, WORKER_CLI, ...args],
    { env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let text = '';
  child.stdout!.on('data', (b: Buffer) => (text += b.toString()));
  child.stderr!.on('data', (b: Buffer) => (text += b.toString()));
  const exit = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  return { child, out: () => text, exit };
}

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  // A pending render with its guide image, as Generate's first step leaves it (no job yet).
  const renderId = randomUUID();
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, instructions, render_no, status,
      inputs)
    values (${renderId}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 'Golden', 'Pendants on',
      1, 'pending', ${sql.json({ style: 'Golden' } as never)})`;
  const guide = await sharp({
    create: { width: 60, height: 40, channels: 3, background: { r: 200, g: 200, b: 200 } },
  })
    .png()
    .toBuffer();
  const up = await adminDb()
    .storage.from('renders')
    .upload(`${tenant}/${projectId}/${renderId}/guide.png`, guide, { contentType: 'image/png' });
  if (up.error) throw up.error;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, [
    'view_projects',
    'run_photoreal_renders',
    'settings_render_models',
  ] as never);
  return { tenant, projectId, renderId, email: m.email };
}

type RenderRow = { status: string; ran_on: string | null; cost_usd: string | null; output_path: string | null };

test.describe('EZD-1104b Local worker program', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1104b-1 the stub worker started in the test claims a job and uploads the test image', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const c = await company();
    await signInAs(c.email);
    const home = await mkdtemp(path.join(tmpdir(), 'ezd-worker-e2e-'));
    let worker: Run | null = null;
    try {
      // Settings > Render models > Connect worker: the owner's one-time token.
      const made = await page.request.post('/api/settings/render-models/worker', { headers: appOriginHeaders() });
      expect(made.status()).toBe(200);
      const { token } = (await made.json()) as { token: string };

      // connect: the worker trades the token for its key and saves it (never printed).
      const origin = test.info().project.use.baseURL!;
      const connect = startWorker(home, ['connect', token, '--url', origin, '--name', 'Office workstation']);
      // EZD-2080: a failed connect prints what the worker wrote, so a red run names its cause.
      expect(await connect.exit, connect.out()).toBe(0);
      expect(connect.out()).toContain('Connected as Office workstation.');
      const saved = JSON.parse(await readFile(path.join(home, '.ezdraft-worker.json'), 'utf8')) as { key: string };
      expect(saved.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(connect.out()).not.toContain(saved.key);

      // run: the first heartbeat marks the worker alive with the stub runner and all three tiers (sorted here).
      worker = startWorker(home, ['run']);
      await expect
        .poll(
          async () =>
            (
              await harnessSql()<{ runner: string | null; tiers: string[] | null; beat: boolean }[]>`
                select runner, array(select unnest(tiers) order by 1) as tiers, last_heartbeat_at is not null as beat from public.render_worker
                where tenant_id = ${c.tenant}::uuid and revoked_at is null`
            )[0] ?? null,
          { timeout: 45_000 },
        )
        .toEqual({ runner: 'stub', tiers: ['fast', 'photoreal', 'standard'], beat: true });

      // Generate's queue step: the render waits for the worker.
      const queued = await page.request.post(`/api/projects/${c.projectId}/renders`, {
        headers: appOriginHeaders(),
        data: { step: 'queue', renderIds: [c.renderId], mask: false },
      });
      expect(queued.status()).toBe(202);

      // The next heartbeat claims it; the worker uploads the stub image and completes.
      await expect
        .poll(
          async () =>
            (
              await harnessSql()<RenderRow[]>`
                select status, ran_on, cost_usd::text, output_path from public.render where id = ${c.renderId}::uuid`
            )[0]!.status,
          { timeout: 75_000, intervals: [1000] },
        )
        .toBe('needs_review');
      const row = (
        await harnessSql()<RenderRow[]>`
          select status, ran_on, cost_usd::text, output_path from public.render where id = ${c.renderId}::uuid`
      )[0]!;
      expect(row.ran_on).toBe('worker');
      expect(Number(row.cost_usd)).toBe(0);
      expect(row.output_path).toBe(`${c.tenant}/${c.projectId}/${c.renderId}/full.png`);

      // The stored image is the stub runner's committed test image, byte for byte.
      const stored = await adminDb().storage.from('renders').download(row.output_path!);
      expect(stored.error).toBeNull();
      const bytes = Buffer.from(await stored.data!.arrayBuffer());
      expect(bytes.equals(await readFile(TEST_IMAGE))).toBe(true);
      expect(worker.out()).not.toContain(saved.key);
      // Ctrl+C stops it cleanly; the network guard would make the exit code 1 had it blocked any request.
      worker.child.kill('SIGTERM');
      expect(await worker.exit).toBe(0);
    } finally {
      if (worker && worker.child.exitCode === null) {
        worker.child.kill('SIGTERM');
        await worker.exit;
      }
      await rm(home, { recursive: true, force: true });
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${c.tenant + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = ${c.tenant}::uuid`;
    }
  });
});
