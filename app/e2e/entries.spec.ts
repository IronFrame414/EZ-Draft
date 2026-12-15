// EZD-020 E1-E7 (vault/plans/EZD-020.md section 4). Untagged, so desktop only. Spawn-CLI tests request no page
// fixture (one browser only; EZD-017 T1 pattern). No import.meta or __dirname (lesson L-017).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, closeHarness, expect, test } from '../test-harness/e2e/test';
import { fieldPerfSession } from './perf-field-session';

type Row = {
  id: string;
  status: string;
  value: number | null;
  details: Record<string, unknown> & {
    url?: string;
    forbidden?: unknown[];
    missingMaps?: unknown[];
    modules?: Record<string, number>;
    watch?: Record<string, number | null>;
    files?: unknown[];
  };
};
type Results = { measurements: Row[] };

function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

const K = 1000;

// EZD-1998: `extra` carries --project and --storage-state for the rows that measure the real field pages.
function runPerf(
  only: string,
  extra: string[] = [],
): {
  status: number | null;
  stdout: string;
  out: string;
  res: Results;
} {
  const root = findRepoRoot();
  const out = mkdtempSync(os.tmpdir() + '/ezd-entries-');
  const r = spawnSync(
    process.execPath,
    [
      path.join(root, 'scripts', 'perf', 'run.mjs'),
      '--base-url',
      String(test.info().project.use.baseURL),
      '--only',
      only,
      '--out',
      out,
      ...extra,
    ],
    { cwd: root, encoding: 'utf8', timeout: 170000 },
  );
  const latest = path.join(out, 'latest.json');
  const res = existsSync(latest)
    ? (JSON.parse(readFileSync(latest, 'utf8')) as Results)
    : { measurements: [] };
  return { status: r.status, stdout: (r.stdout ?? '') + (r.stderr ?? ''), out, res };
}

function rowOf(res: Results, id: string): Row {
  const row = res.measurements.find((m) => m.id === id);
  expect(row, id).toBeDefined();
  return row as Row;
}

// EZD-1998 (AC-EZD-1998-1): the field pack rows measure the seeded project's real page, not /dev/entry/field.
const baseURL = () => String(test.info().project.use.baseURL);
const fieldPage = (projectId: string) => `/projects/${projectId}/field`;

test.afterAll(async () => {
  await cleanup();
  await closeHarness();
});

const WATCH = ['@sentry/', '@supabase/realtime-js', '@radix-ui/', 'radix-ui'];
const MARKER = 'ezd-lazy-sample-7f3a';

test.describe('EZD-020 entry points and lazy chunks', () => {
  test('EZD-020 done when: the client link and field pack bundles contain no editor or 3D code @smoke', async ({
    browser,
  }) => {
    test.setTimeout(240000);
    const field = await fieldPerfSession(browser, baseURL());
    const r = runPerf('entry-contents:field-pack,entry-contents:client-link', field.args);
    expect(r.status, r.stdout).toBe(0);
    const urls: Record<string, string> = {
      'entry-contents:field-pack': fieldPage(field.projectId),
      // EZD-1202: measured at the real client link page.
      'entry-contents:client-link': '/c/not-a-token',
    };
    for (const id of Object.keys(urls)) {
      const row = rowOf(r.res, id);
      expect(row.status, id).toBe('pass');
      expect(row.value, id).toBe(0);
      expect(row.details.forbidden, id).toEqual([]);
      expect(row.details.missingMaps ?? [], id).toHaveLength(0);
      expect(row.details.url, id).toBe(urls[id]);
      const keys = Object.keys(row.details.modules ?? {});
      expect(
        keys.some((k) => k.startsWith('app:')),
        id,
      ).toBe(true);
      expect(keys, id).toContain('app:lib/messages/MessagesProvider.tsx');
      expect(keys, id).toContain('pkg:react-dom');
    }
  });

  test('EZD-020 E2 the method sees editor code where it is', async () => {
    test.setTimeout(180000);
    const r = runPerf('entry-contents:editor');
    expect(r.status, r.stdout).toBe(0);
    const row = rowOf(r.res, 'entry-contents:editor');
    expect(row.status).toBe('pass');
    expect(row.value).toBe(0);
    expect(
      Object.keys(row.details.modules ?? {}).some((k) => k.startsWith('app:components/shell/')),
    ).toBe(true);
  });

  test('EZD-020 E3 office and sign-in', async () => {
    test.setTimeout(180000);
    const r = runPerf('entry-contents:office,entry-contents:sign-in');
    expect(r.status, r.stdout).toBe(0);
    for (const id of ['entry-contents:office', 'entry-contents:sign-in']) {
      const row = rowOf(r.res, id);
      expect(row.status, id).toBe('pass');
      expect(row.value, id).toBe(0);
    }
  });

  test('EZD-020 E4 size budgets now active', async ({ browser }) => {
    test.setTimeout(240000);
    const field = await fieldPerfSession(browser, baseURL());
    const r = runPerf('js-size:projects-settings,js-size:field-pack,js-size:client-link', field.args);
    expect(r.status, r.stdout).toBe(0);
    const urls: Record<string, string> = {
      'js-size:projects-settings': '/dev/entry/office',
      'js-size:field-pack': fieldPage(field.projectId),
      // EZD-1202: measured at the real client link page.
      'js-size:client-link': '/c/not-a-token',
    };
    for (const [id, url] of Object.entries(urls)) {
      const row = rowOf(r.res, id);
      expect(row.status, id).toBe('pass');
      expect(row.value as number, id).toBeGreaterThan(0);
      // EZD-1996: the row's value now counts CSS too (AC-EZD-1996-3); the 200,000 here is the JavaScript, and the
      // whole download is held to the row's budget.
      expect((row.details as { jsBytes: number }).jsBytes, id).toBeLessThanOrEqual(200 * K);
      expect(row.value as number, id).toBeLessThanOrEqual((row as unknown as Record<string, number>).budget);
      expect(row.details.url, id).toBe(url);
      const files = row.details.files as unknown[];
      expect(files.length, id).toBeGreaterThan(0);
      for (const f of files) {
        const u = typeof f === 'string' ? f : String((f as { url?: string }).url);
        const p = u.startsWith('http') ? new URL(u).pathname : u;
        expect(p.startsWith('/_next/static/'), `${id} ${u}`).toBe(true);
      }
    }
  });

  // EZD-2082 (this test is the ticket's proof; the ticket changes nothing else):
  // AC-EZD-2082-1: the marker module is not downloaded before the press, is downloaded from /_next/static/ on the
  // first press and is not downloaded again on the second; the error-tracker download is let finish before counting.
  // AC-EZD-2082-2: the three marker and count assertions below are as EZD-020 wrote them; nothing is loosened.
  // AC-EZD-2082-3: this is the test run 5 times in a row under the CI settings (CI=1, --repeat-each 5).
  // AC-EZD-2082-4 (the gate passes): the gate's e2e stage runs this test, the one that was failing.
  test('EZD-020 E5 lazy module loads on first use', async ({ page }) => {
    test.setTimeout(60000);
    const scripts: { url: string; body: string }[] = [];
    const pending: Promise<void>[] = [];
    page.on('response', (resp) => {
      const url = resp.url();
      const type = resp.headers()['content-type'] ?? '';
      if (resp.request().resourceType() === 'script' || /javascript/.test(type)) {
        pending.push(
          resp
            .text()
            .then((body) => {
              scripts.push({ url, body });
            })
            .catch(() => undefined),
        );
      }
    });
    await page.goto('/dev/lazy');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);
    await Promise.all(pending);
    expect(scripts.some((s) => s.body.includes(MARKER))).toBe(false);
    await expect(page.getByTestId('lazy-result')).toHaveText('');

    // EZD-2082: the first input on a page starts the error-tracker (Sentry SDK) download (EZD-2080,
    // lib/errors/browser-start.ts). The first press below would be that first input, and its SDK chunks could land
    // after the first count and be read as a second download of the lazy module. So the pointer is moved first and
    // the SDK download is let finish (its GlobalHandlers integration has arrived and no further script arrives for a second)
    // before anything is counted. The marker checks and the counts themselves are unchanged.
    await page.mouse.move(20, 20);
    await expect
      .poll(() => scripts.some((s) => s.body.includes('GlobalHandlers')), { timeout: 30000 })
      .toBe(true);
    // Still: no script has arrived or been read for a full second (the SDK can be more than one chunk).
    for (let seen = -1; seen !== pending.length; ) {
      seen = pending.length;
      await page.waitForTimeout(1000);
      await Promise.all(pending);
    }
    expect(scripts.some((s) => s.body.includes(MARKER))).toBe(false);

    const before = scripts.length;
    await page.getByTestId('lazy-load').click();
    await expect(page.getByTestId('lazy-result')).toHaveText(MARKER);
    await Promise.all(pending);
    const added = scripts.slice(before);
    expect(
      added.some(
        (s) => new URL(s.url).pathname.startsWith('/_next/static/') && s.body.includes(MARKER),
      ),
    ).toBe(true);

    const afterFirst = scripts.length;
    await page.getByTestId('lazy-load').click();
    await page.waitForTimeout(500);
    await Promise.all(pending);
    expect(scripts.length).toBe(afterFirst);
  });

  test('EZD-020 E6 entries render under their groups', async ({ page }) => {
    for (const name of ['office', 'editor', 'field', 'client']) {
      const resp = await page.goto(`/dev/entry/${name}`);
      expect(resp?.status(), name).toBe(200);
      await expect(page.locator(`[data-entry="${name}"]`), name).toHaveCount(1);
      if (name === 'editor') {
        await expect(page.locator('[data-shell-region="frame"]')).toHaveCount(1);
      }
      if (name === 'field' || name === 'client') {
        await expect(page.locator('[data-phone-region="frame"]'), name).toHaveCount(1);
        await expect(page.locator('[data-shell-region]'), name).toHaveCount(0);
      }
    }
  });

  test('EZD-020 E7 bundle report from the real build', async ({ browser }) => {
    test.setTimeout(240000);
    const field = await fieldPerfSession(browser, baseURL());
    const r = runPerf('entry-contents:field-pack,entry-contents:editor,js-size:field-pack', field.args);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('BUNDLE REPORT');
    const md = readFileSync(path.join(r.out, 'bundle-report.md'), 'utf8');
    for (const id of ['entry-contents:field-pack', 'entry-contents:editor']) {
      const at = md.indexOf(`## ${id}`);
      expect(at, id).toBeGreaterThanOrEqual(0);
      const next = md.indexOf('\n## ', at + 1);
      const section = md.slice(at, next === -1 ? undefined : next);
      expect(section, id).toContain('pkg:react-dom');
      for (const w of WATCH) expect(section, `${id} ${w}`).toContain(w);
    }
    const fieldAt = md.indexOf('## entry-contents:field-pack');
    const fieldNext = md.indexOf('\n## ', fieldAt + 1);
    const fieldSection = md.slice(fieldAt, fieldNext === -1 ? undefined : fieldNext);
    const size = rowOf(r.res, 'js-size:field-pack').value as number;
    expect(
      fieldSection.includes(String(size)) || fieldSection.includes(size.toLocaleString('en-US')),
    ).toBe(true);
    // EZD-2080: the Sentry SDK is downloaded at the first error or the first input (lib/errors/browser-start.ts),
    // so no entry's first download holds it; the entry holds the error watcher that asks for it.
    for (const id of ['entry-contents:field-pack', 'entry-contents:editor']) {
      expect(rowOf(r.res, id).details.watch?.['@sentry/'] ?? 0, id).toBe(0);
      expect(Object.keys(rowOf(r.res, id).details.modules ?? {}), id).toContain('app:lib/errors/browser-start.ts');
    }
  });
});

test.describe('EZD-341 office entry size and Sentry start', () => {
  const SIZE_IDS = [
    'js-size:editor',
    'js-size:sign-in',
    'js-size:auth-confirm',
    'js-size:projects-settings',
    'js-size:field-pack',
    'js-size:field-measure',
    'js-size:client-link',
  ];
  const DEFAULTS = [
    'EventFilters',
    'FunctionToString',
    'ConversationId',
    'BrowserApiErrors',
    'Breadcrumbs',
    'Console',
    'HttpContext',
    'CultureContext',
    'BrowserSession',
  ];
  const BACKTICK = String.fromCharCode(96);
  const quoted = (name: string, body: string) =>
    ['"', "'", BACKTICK].some((q) => body.includes(q + name + q));

  // AC-EZD-2158-4 (no route goes over its download budget): this run of every size row is that check; with the
  // EZD-2158 loading screens Field measure was 225,561 bytes here (budget 200,000) until its Projects prefetch moved.
  test('EZD-341 B1 office entry at or under 200,000 bytes and every size row within its budget', async ({
    browser,
  }) => {
    test.setTimeout(240000);
    const field = await fieldPerfSession(browser, baseURL());
    const r = runPerf(SIZE_IDS.join(','), field.args);
    try {
      expect(r.status, r.stdout).toBe(0);
      for (const id of SIZE_IDS) {
        const row = rowOf(r.res, id);
        expect(row.status, id).toBe('pass');
        expect(row.value as number, id).toBeGreaterThan(0);
        const budget = (row as unknown as Record<string, number>).budget;
        expect(row.value as number, id).toBeLessThanOrEqual(budget);
      }
      const office = rowOf(r.res, 'js-size:projects-settings');
      expect(office.details.url).toBe('/dev/entry/office');
      // EZD-1996: the row's value now counts CSS too (AC-EZD-1996-3); AC-EZD-341-1's 200,000 is the JavaScript.
      expect((office.details as { jsBytes: number }).jsBytes).toBeLessThanOrEqual(200 * K);
      expect(office.value as number).toBeLessThanOrEqual((office as unknown as Record<string, number>).budget);
    } finally {
      rmSync(r.out, { recursive: true, force: true });
    }
  });

  for (const url of ['/dev/entry/office', '/dev/entry/field', '/dev/entry/client']) {
    test(`EZD-341 B2 ${url} scripts carry no Sentry default integrations`, async ({ page }) => {
      test.setTimeout(60000);
      const bodies: string[] = [];
      const pending: Promise<void>[] = [];
      page.on('response', (resp) => {
        const type = resp.headers()['content-type'] ?? '';
        if (
          new URL(resp.url()).pathname.startsWith('/_next/static/') &&
          (resp.request().resourceType() === 'script' || /javascript/.test(type))
        ) {
          pending.push(
            resp
              .text()
              .then((b) => {
                bodies.push(b);
              })
              .catch(() => undefined),
          );
        }
      });
      await page.goto(url);
      await page.waitForLoadState('load');
      await page.waitForTimeout(1000);
      // EZD-2080: the SDK is downloaded at the first input (lib/errors/browser-start.ts), so the pointer is moved
      // and the scripts read are the page's own and the SDK's.
      await page.mouse.move(20, 20);
      await page.waitForTimeout(1000);
      await Promise.all(pending);
      const joined = bodies.join('\n');
      for (const n of ['GlobalHandlers', 'LinkedErrors', 'Dedupe']) {
        expect(quoted(n, joined), `control ${n}`).toBe(true);
      }
      for (const n of DEFAULTS) {
        expect(quoted(n, joined), n).toBe(false);
      }
    });
  }
});

// EZD-2138 (AC-EZD-2138-1): headless Chromium on Linux (the GitHub runner) sends a pointermove at the viewport's
// corner, client (0, 0), when a page first lays out. The error watcher took it for the person's first input and
// downloaded the Sentry SDK into the editor's first download there (E7 above read 74,724 bytes of @sentry/). The same
// event is sent here by hand, so the Mac proves what the runner sees.
// AC-EZD-2138-4 (the gate passes): the gate's e2e stage runs this file. E7 above is the test that failed the gate on
// the runner; P1 below fails on any machine when the browser-made move downloads the SDK again.
test.describe('EZD-2138 a browser-made pointer move does not download the Sentry SDK', () => {
  test('EZD-2138 P1 a pointermove at (0, 0) on the editor entry downloads no SDK; the first real move does', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const bodies: string[] = [];
    const pending: Promise<void>[] = [];
    page.on('response', (resp) => {
      const type = resp.headers()['content-type'] ?? '';
      if (
        new URL(resp.url()).pathname.startsWith('/_next/static/') &&
        (resp.request().resourceType() === 'script' || /javascript/.test(type))
      ) {
        pending.push(
          resp
            .text()
            .then((b) => {
              bodies.push(b);
            })
            .catch(() => undefined),
        );
      }
    });
    const sdkHere = () => bodies.some((b) => b.includes('GlobalHandlers'));
    await page.goto('/dev/entry/editor');
    await page.waitForLoadState('load');
    await expect(page.locator('[data-entry="editor"]')).toHaveCount(1);

    // The move was seen by the page at (0, 0), as the runner's browser sends it.
    await page.evaluate(() => {
      const w = window as unknown as { __ezd2138: { x: number; y: number }[] };
      w.__ezd2138 = [];
      window.addEventListener('pointermove', (e) => w.__ezd2138.push({ x: e.clientX, y: e.clientY }), true);
    });
    await page.mouse.move(0, 0);
    await page.mouse.move(0, 0);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __ezd2138: unknown[] }).__ezd2138.length))
      .toBeGreaterThanOrEqual(1);
    expect(
      await page.evaluate(() => (window as unknown as { __ezd2138: { x: number; y: number }[] }).__ezd2138),
    ).toContainEqual({ x: 0, y: 0 });
    await page.waitForTimeout(2000);
    await Promise.all(pending);
    expect(sdkHere()).toBe(false);

    // The person's first real move still downloads it (EZD-2080).
    await page.mouse.move(20, 20);
    await expect
      .poll(
        async () => {
          await Promise.all(pending);
          return sdkHere();
        },
        { timeout: 30000 },
      )
      .toBe(true);
  });
});
