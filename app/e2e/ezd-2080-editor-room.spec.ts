// EZD-2080 (AC-EZD-2080-2): the real editor route, measured as EZD-120c B11 and EZD-423 A1 measure it (compressed
// JavaScript and CSS the page downloads with no user action, gzip level 6), holds at most 480,000 bytes, so the
// 500,000-byte budget (11 Budgets "editor before its lazy parts") has room for a few bytes of drift between builds.
// What made the room: the Sentry browser SDK is downloaded at the first error or the first input, not with the page
// (app/src/lib/errors/browser-start.ts). R2 and R3 hold EZD-024's "browser error reporting, always on" for errors
// that come before any input: an uncaught error and an unhandled rejection still reach the Sentry stub, marked as
// the SDK's global handlers mark them.
// AC-EZD-2080-3 ("The editor, Plan, 3D and the other editor tabs still work"): R4 opens the benchmark project and goes
// Plan, 3D, Sheets and back to Plan after the change, and an error thrown in the editor then is reported by the SDK
// that the first input downloaded. The size tests the criterion names (editor.spec.ts B11, plan-canvas.spec.ts B8,
// editor-drawing-lazy.spec.ts A1, editor-zod-mini.spec.ts Z1) are unchanged and run in the gate's e2e stage.
// AC-EZD-2080-4 (the gate passes): the gate's e2e stage runs this file; R1 is the measure that sat on the limit.
// AC-EZD-2080-1 is proved in scripts/perf/__tests__/editor-measure.test.mjs.
// Untagged, so desktop 1600 x 1000. Fixture S in its own company with its own member.
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  eventsIn,
  expect,
  readSentryStubOutboxDir,
  setPermissions,
  signedInJsContents,
  signedInJsSize,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { open3dTab } from './helpers/scene-3d';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

// AC-EZD-2080-2: "the editor route measures at most 480,000 bytes".
const EDITOR_ROOM_LIMIT = 480_000;

const nonce = () =>
  Array.from({ length: 12 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const reported = (message: string) =>
  eventsIn(readSentryStubOutboxDir(process.env.SENTRY_STUB_DIR as string)).filter(
    (e) => e.exception?.values?.[0]?.value === message,
  );
type Mechanism = { exception?: { values?: { mechanism?: { type?: string; handled?: boolean } }[] } };
const mechanismOf = (e: unknown) => (e as Mechanism).exception?.values?.[0]?.mechanism;

test.describe('EZD-2080 editor download room', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-2080 R1 the editor route downloads at most 480,000 compressed bytes before any input', async ({
    page,
    browser,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
    await signInAs(user.email);
    const url = `/projects/${ids.P1}`;
    await page.goto(url);
    await expectEditorReady(page);
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready');

    const state = await page.context().storageState();
    const size = await signedInJsSize(browser, state, url);
    expect('error' in size).toBe(false);
    // The error watcher is in the first load; the SDK is not.
    const contents = await signedInJsContents(browser, state, url, 'editor');
    expect('error' in contents).toBe(false);
    const modules = Object.keys((contents.details as { modules?: Record<string, number> }).modules ?? {});
    expect(modules).toContain('app:lib/errors/browser-start.ts');
    expect(modules.filter((m) => m.startsWith('pkg:@sentry/'))).toEqual([]);
    console.log(`EZD-2080 editor route compressed download: ${'value' in size ? size.value : 'error'} bytes`);
    expect('value' in size ? size.value : Infinity).toBeLessThanOrEqual(EDITOR_ROOM_LIMIT);
  });

  test('EZD-2080 R2 an uncaught error before any input reaches the Sentry stub as an unhandled onerror report', async ({
    page,
  }) => {
    const message = 'EZD-2080 uncaught ' + nonce();
    await page.goto('/dev/errors?nonce=none');
    await expect(page.getByTestId('throw')).toHaveCount(1);
    // Thrown from a timer, not from an input handler: nothing has been pressed or moved.
    await page.evaluate((m) => {
      setTimeout(() => {
        throw new Error(m);
      }, 0);
    }, message);
    await expect.poll(() => reported(message).length, { timeout: 10000 }).toBe(1);
    const event = reported(message)[0]!;
    expect(event.tags['ezd.source']).toBe('browser');
    // @sentry/browser globalHandlersIntegration: window.onerror reports are unhandled, of type
    // auto.browser.global_handlers.onerror.
    expect(mechanismOf(event)?.handled).toBe(false);
    expect(mechanismOf(event)?.type).toBe('auto.browser.global_handlers.onerror');
    // Reported once: the watcher handed it over and stopped.
    await page.waitForTimeout(1500);
    expect(reported(message)).toHaveLength(1);
  });

  test('EZD-2080 R3 an unhandled rejection before any input reaches the Sentry stub once', async ({ page }) => {
    const message = 'EZD-2080 rejection ' + nonce();
    await page.goto('/dev/errors?nonce=none');
    await expect(page.getByTestId('throw')).toHaveCount(1);
    await page.evaluate((m) => {
      void Promise.reject(new Error(m));
    }, message);
    await expect.poll(() => reported(message).length, { timeout: 10000 }).toBe(1);
    const event = reported(message)[0]!;
    expect(event.tags['ezd.source']).toBe('browser');
    expect(mechanismOf(event)?.handled).toBe(false);
    expect(mechanismOf(event)?.type).toBe('auto.browser.global_handlers.onunhandledrejection');
    await page.waitForTimeout(1500);
    expect(reported(message)).toHaveLength(1);
  });

  // AC-EZD-2097-3: this test read the Sentry stub folder while the stub was still writing a file and failed
  // with "Unexpected end of JSON input" (audit flaky-tests 2026-12-11 A11). The stub now renames each file
  // into place when it is whole; the test itself is unchanged.
  test('AC-EZD-2080-3 EZD-2080 R4 the editor opens and Plan, 3D and Sheets still work; an error after input is reported', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tab = (name: string) =>
      page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
    const tenant = await createTenant();
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ] as never);
    await signInAs(user.email);
    const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
    expect([200, 201]).toContain(made.status());
    const projectId = ((await made.json()) as { project: { id: string } }).project.id;
    await page.goto(`/projects/${projectId}`);
    await expectEditorReady(page);
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });
    await expect(tab('Plan')).toHaveAttribute('aria-current', 'page');

    await open3dTab(page);
    await expect(tab('3D')).toHaveAttribute('aria-current', 'page');

    await tab('Sheets').click();
    await expect(tab('Sheets')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('sheet-preview')).toBeVisible();

    await tab('Plan').click();
    await expect(tab('Plan')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('plan-canvas')).toHaveAttribute('data-plan-state', 'ready');

    // The presses above were the first input, so the SDK is in; an uncaught error in the editor reaches the stub.
    const message = 'EZD-2080 editor ' + nonce();
    await page.evaluate((m) => {
      setTimeout(() => {
        throw new Error(m);
      }, 0);
    }, message);
    await expect.poll(() => reported(message).length, { timeout: 10000 }).toBe(1);
    await page.goto('about:blank');
  });
});
