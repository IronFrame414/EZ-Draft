// EZD-1709b: helpers shared by the case tables of app/e2e/screen-states-editor-tabs.spec.ts (one module per group of
// editor screens). Not a spec: Playwright runs only *.spec.ts. Each case makes its own company (never tenant 1).
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  type Network,
  type Sessions,
  type SignedIn,
  test,
  type expectTouchTargets,
} from '../../test-harness/e2e/test';
import { seedFixtureS } from '../../test-harness/projects-fixture';

// Playwright's types, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
export type Page = Parameters<typeof expectTouchTargets>[0];
export type Locator = ReturnType<Page['getByTestId']>;
export type Route = Parameters<Exclude<Parameters<Page['route']>[1], undefined>>[0];

// The fixtures a case may use (from test-harness/e2e/test.ts).
export type Fx = {
  page: Page;
  signInAs: (email: string) => Promise<SignedIn>;
  network: Network;
  sessions: Sessions;
};
// One States row: `screen` as the spec names it ("S03"), `row` the bullet's opening words, `run` the check.
// `timeout` (ms) when the case needs longer than the default.
export type Case = { screen: string; row: string; timeout?: number; run: (fx: Fx) => Promise<void> };

export const EDITOR = ['view_projects', 'edit_model'];
export const VIEWER = ['view_projects'];
export const NO_ACCESS = "You don't have access to this. Ask your supervisor.";
export const DB_DOWN = JSON.stringify({
  error: { code: 'db_unavailable', message_key: 'error.db_unavailable' },
});

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);
export const rail = (page: Page) => page.locator('[data-shell-region="rail"]');
export const tool = (page: Page, id: string) => page.locator(`[data-rail-tool="${id}"]`);
export const aside = (page: Page) => page.locator('[data-shell-region="inspector"]');
export const fail500 = (route: Route) =>
  route.fulfill({ status: 500, contentType: 'application/json', body: DB_DOWN });

// A member of `tenant` holding `permissions`, with a display name (lock banners show it).
export async function member(tenant: string, permissions: string[], name = 'Alex Holder') {
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, permissions as never);
  const { error } = await adminDb().from('app_user').update({ name }).eq('id', m.appUserId);
  if (error) throw new Error(`name update failed: ${error.code}`);
  return m;
}

// A new company with fixture S (P1 "bravo", floor "Floor 1") and one member holding `permissions`.
export async function company(permissions: string[] = EDITOR, name = 'Alex Holder') {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await member(tenant, permissions, name);
  return { tenant, ids, user };
}

// Holds every request `match` accepts until the returned release is called.
export async function hold(page: Page, match: string | RegExp | ((url: URL) => boolean)) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(match, async (route) => {
    await gate;
    await route.continue();
  });
  return release;
}

// Opens the plan editor of `projectId`, waits until it is ready, then gives it the first input that loads the
// lock UI (11 rule 7; as editor-states.spec.ts).
export async function openEditor(page: Page, projectId: string, path = '') {
  await page.goto(`/projects/${projectId}${path}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
}

type Obj = { id: string; type: string; data: Record<string, unknown> };
type EditorWin = { __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] } };

export const objects = (page: Page) =>
  page.evaluate(() => (window as unknown as EditorWin).__ezdraftEditor.objects());

// Applies model changes through the editor's test hook (as editor-states.spec.ts).
export async function edit(page: Page, changes: Array<{ id: string; value: unknown }>) {
  await page.waitForFunction(() => '__ezdraftEditor' in window);
  return page.evaluate(
    (c) => (window as unknown as EditorWin).__ezdraftEditor.edit(c),
    changes,
  );
}

export const savedJustNow = (page: Page) =>
  expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

// Registers one test per case, titled "<screen> · <row>", inside the spec's describe; that describe's afterAll calls
// cleanUp, which removes the companies the cases made.
export function register(cases: Case[]) {
  for (const c of cases) {
    test(`${c.screen} · ${c.row}`, async ({ page, signInAs, network, sessions }) => {
      if (c.timeout) test.setTimeout(c.timeout);
      await c.run({ page, signInAs, network, sessions });
    });
  }
}

export async function cleanUp() {
  try {
    await cleanup();
  } finally {
    await closeHarness();
  }
}
