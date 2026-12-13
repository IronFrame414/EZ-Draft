// EZD-2089 (AC-EZD-2089-1): the one way a browser spec waits for the editor to be ready.
// The editor reads `ready` (`data-editor-state` on the `editor-state` element) when the model read is back, and the
// app sets no time limit on that read. EZD-2079 measured it at 4.6 s after a reload on the GitHub runner (CI run
// 48386529942), which with the page load before it is over Playwright's default 5 s; 19 CI failures in the
// flaky-tests audit of 2026-12-11 (A2) stopped at this wait with the page still reading "loading". So every spec
// gives it the 30 s EZD-2079 settled on, through this helper. A spec that needs longer (the benchmark project,
// EZD-1971) passes its own limit; a limit under 30 s is not taken.
// editor-ready.test.ts fails when a file under app/e2e waits for `ready` any other way.
import { expect, type expectTouchTargets } from './test';

export const EDITOR_READY_TIMEOUT_MS = 30_000;

// Playwright's Page, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
type Page = Parameters<typeof expectTouchTargets>[0];

export async function expectEditorReady(
  page: Page,
  options: { timeout?: number } = {},
): Promise<void> {
  await expect(page.getByTestId('editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: Math.max(EDITOR_READY_TIMEOUT_MS, options.timeout ?? 0),
  });
}
