// EZD-1709c: helpers shared by the case tables of app/e2e/screen-states-phone-client.spec.ts (one module per screen
// group). Not a spec: Playwright runs only *.spec.ts. Each case makes its own company (never tenant 1).
import {
  cleanup,
  closeHarness,
  expect,
  type Network,
  type Sessions,
  type SignedIn,
  test,
  type expectTouchTargets,
} from '../../test-harness/e2e/test';

// Playwright's types, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
export type Page = Parameters<typeof expectTouchTargets>[0];
export type Locator = ReturnType<Page['getByTestId']>;
export type Route = Parameters<Exclude<Parameters<Page['route']>[1], undefined>>[0];
type Context = Page extends { context(): infer C } ? C : never;

export type Fx = {
  page: Page;
  context: Context;
  signInAs: (email: string) => Promise<SignedIn>;
  network: Network;
  sessions: Sessions;
};
// One States row: `screen` as the spec names it ("S17"), `row` the bullet's opening words, `run` the check.
// `noWorker`: the case stubs /api/* answers with page.route, which the service worker would answer first
// (sw-rules.mjs NETWORK_ONLY_PATHS), so the worker is not started (as ezd-2025-field-failures.spec.ts).
export type Case = {
  screen: string;
  row: string;
  timeout?: number;
  noWorker?: boolean;
  run: (fx: Fx) => Promise<void>;
};

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);

export const refuse = (status: number, code: string) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code, message_key: `error.${code}` } }),
});

// Holds every request `match` accepts until the returned release is called.
export async function hold(page: Page, match: string | RegExp | ((url: URL) => boolean)) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(match, async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  return release;
}

export { expect };

// One test per case, titled "<screen> · <row> @phone": the phone screens run in the phone project (390 x 844,
// WebKit; devices.ts). The spec's describe calls cleanUp after all.
export function register(cases: Case[]) {
  const one = (c: Case) =>
    test(`${c.screen} · ${c.row}`, { tag: ['@phone'] }, async ({ page, context, signInAs, network, sessions }) => {
      if (c.timeout) test.setTimeout(c.timeout);
      await c.run({ page, context, signInAs, network, sessions });
    });
  for (const c of cases.filter((x) => !x.noWorker)) one(c);
  const blocked = cases.filter((x) => x.noWorker);
  if (blocked.length > 0) {
    test.describe('without the service worker', () => {
      test.use({ serviceWorkers: 'block' });
      for (const c of blocked) one(c);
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
