// EZD-2085 (AC-EZD-2085-1): the one way a browser spec turns Plan to the Ceiling surface and waits for it.
// What the CI trace showed (run 48597249765, e2e devices shard 2, the same failure in fixture-schedule.spec.ts:163):
// the press on Ceiling is not lost. The switcher takes it at once and the editor starts the lazy RCP code
// (features/ceiling.tsx `rcpModule.load()`); the plan draws the ceiling only when that code is in
// (`showRcp` -> `plan.setSurface`). On the runner those chunks, each passed through the test harness's request
// routing from the one `next start` server the four workers share, took 3.9 to 4.1 s each and the last landed 4.7 s
// after the press, so an `expect.poll` with its 5 s limit gave up with `drawn().surface` still "floor".
// So, as helpers/scene-3d.ts does for the 3D tab, the wait is on what the app reports, in parts:
// 1. before the press, the plan is ready to take a surface change: the switcher shows Floor pressed and the plan hook
//    reports a drawn frame;
// 2. the press is taken: the switcher shows Ceiling pressed;
// 3. the ceiling is drawn: `drawn().surface` is "ceiling". The app sets no time limit on the lazy load, so the specs
//    give it the 30 s they give the editor's own load and the 3D scene's.
import { expect, type expectTouchTargets } from '../../test-harness/e2e/test';

// The load of the lazy RCP code: the specs' limit for the editor's load.
export const PLAN_SURFACE_LOAD_TIMEOUT_MS = 30_000;

// Playwright's Page, read off the harness (only *.spec.ts files import @playwright/test: conventions C7).
type Page = Parameters<typeof expectTouchTargets>[0];

type Win = {
  __ezdraftPlan?: { drawn(): { surface: string }; stats(): { frames: number } };
};

// Presses Ceiling on the left panel's surface switcher (Plan on Floor) and waits until the plan draws the ceiling.
export async function showCeilingSurface(page: Page): Promise<void> {
  await expect(page.getByTestId('surface-floor')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(
    () => ((window as unknown as Win).__ezdraftPlan?.stats().frames ?? 0) > 0,
    null,
    { timeout: PLAN_SURFACE_LOAD_TIMEOUT_MS, polling: 100 },
  );
  await page.getByTestId('surface-ceiling').click();
  await expect(page.getByTestId('surface-ceiling')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(
    () => (window as unknown as Win).__ezdraftPlan?.drawn().surface === 'ceiling',
    null,
    { timeout: PLAN_SURFACE_LOAD_TIMEOUT_MS, polling: 100 },
  );
}
