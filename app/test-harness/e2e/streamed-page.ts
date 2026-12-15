// EZD-2158: a page behind a loading.tsx is streamed. Its content arrives in a hidden block and React moves it into
// place a moment later (after the next frame, and after the block's stylesheets have loaded), so for that moment the
// content is in the document but not on screen. Before EZD-2158 only six Settings pages were streamed; now Projects,
// the editor and the field pages are, and a spec that measures right after `goto` (a bounding box, a screenshot)
// could run in that moment (disabled-tool B1 in this ticket's gate run; the same race is the likely cause of the
// S15a and sign-out B4 failures of its first two tries).
// So `goto` and `reload` on a harness page also wait until no streamed block is still waiting to be moved into
// place: when they return, a loaded page is on screen, as it was before streaming. Nothing else changes: a
// navigation that asks for less than a loaded page (`waitUntil: 'commit'` or `'domcontentloaded'`) is left alone.
import type { BrowserContext, Page } from '@playwright/test';

/** React's hidden block of streamed content that has arrived and is not yet in place (`<div hidden id="S:0">`). */
export const PENDING_STREAMED_BLOCK = 'div[hidden][id^="S:"]';

type WaitUntil = { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit' };

const loadsThePage = (options: WaitUntil | undefined): boolean =>
  options?.waitUntil === undefined ||
  options.waitUntil === 'load' ||
  options.waitUntil === 'networkidle';

const patched = new WeakSet<Page>();

async function streamedContentInPlace(page: Page): Promise<void> {
  await page.waitForFunction(
    (selector) => document.querySelector(selector) === null,
    PENDING_STREAMED_BLOCK,
  );
}

/** Makes `page.goto` and `page.reload` return only once the streamed content of the loaded page is in place. */
export function waitForStreamedContent(page: Page): void {
  if (patched.has(page)) return;
  patched.add(page);
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (url, options) => {
    const response = await goto(url, options);
    if (loadsThePage(options)) await streamedContentInPlace(page);
    return response;
  };
  page.reload = async (options) => {
    const response = await reload(options);
    if (loadsThePage(options)) await streamedContentInPlace(page);
    return response;
  };
}

/** The same for every page of the context, open now or opened later. */
export function waitForStreamedContentIn(context: BrowserContext): void {
  for (const page of context.pages()) waitForStreamedContent(page);
  context.on('page', waitForStreamedContent);
}
