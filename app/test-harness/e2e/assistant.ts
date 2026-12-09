// EZD-2078: the one way a browser spec opens the Assistant panel from the rail. The panel's module is downloaded on
// the first press (editor/assistant/assistant-loader.ts), and the rail button is marked aria-busy until that download
// lands. On the GitHub runner the download took over 5 s (CI run 48300327530: 31 chunk requests, 260 KB, each body 4.3
// to 5.1 s), so a check of the panel right after the press gave up while the app was still waiting. The helper waits
// on the state the app reports: the button is no longer busy. The app itself waits for the download without a limit;
// the 30 s here are on that download only (the same room EZD-2076 gives the photo preparation), and every check
// after it keeps its own limit.
import { expect, type Page } from '@playwright/test';

export const ASSISTANT_LOAD_TIMEOUT_MS = 30_000;

export async function openAssistant(page: Page): Promise<void> {
  const button = page.locator('[data-rail-tool="assistant"]');
  await button.click();
  await expect(button).not.toHaveAttribute('aria-busy', 'true', {
    timeout: ASSISTANT_LOAD_TIMEOUT_MS,
  });
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}
