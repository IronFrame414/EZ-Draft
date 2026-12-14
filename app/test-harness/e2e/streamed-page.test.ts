// EZD-2158: `goto` and `reload` on a harness page wait for streamed content to be in place (streamed-page.ts).
// Expected values: the rule in that file's header (a loaded page waits, a navigation that asks for less does not;
// every page of the context, open now or later; a page is patched once) and React's hidden streamed block
// (`<div hidden id="S:…">`).
import type { BrowserContext, Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import {
  PENDING_STREAMED_BLOCK,
  waitForStreamedContent,
  waitForStreamedContentIn,
} from './streamed-page';

function fakePage() {
  const calls: string[] = [];
  const page = {
    goto: vi.fn(async () => {
      calls.push('goto');
      return 'goto-response';
    }),
    reload: vi.fn(async () => {
      calls.push('reload');
      return 'reload-response';
    }),
    waitForFunction: vi.fn(async () => {
      calls.push('wait');
    }),
  };
  return { page: page as unknown as Page, raw: page, calls };
}

describe('EZD-2158 streamed pages in the browser harness', () => {
  it('names the hidden block React streams content in', () => {
    expect(PENDING_STREAMED_BLOCK).toBe('div[hidden][id^="S:"]');
  });

  it('goto waits for streamed content after the load, and returns the response', async () => {
    const { page, raw, calls } = fakePage();
    waitForStreamedContent(page);
    expect(await page.goto('/')).toBe('goto-response');
    expect(calls).toEqual(['goto', 'wait']);
    expect(raw.waitForFunction).toHaveBeenCalledWith(expect.any(Function), PENDING_STREAMED_BLOCK);
  });

  it('goto with load or networkidle waits; with commit or domcontentloaded it does not', async () => {
    for (const [waitUntil, waits] of [
      ['load', true],
      ['networkidle', true],
      ['commit', false],
      ['domcontentloaded', false],
    ] as const) {
      const { page, calls } = fakePage();
      waitForStreamedContent(page);
      await page.goto('/', { waitUntil });
      expect(calls, waitUntil).toEqual(waits ? ['goto', 'wait'] : ['goto']);
    }
  });

  it('reload waits the same way', async () => {
    const { page, calls } = fakePage();
    waitForStreamedContent(page);
    expect(await page.reload()).toBe('reload-response');
    await page.reload({ waitUntil: 'commit' });
    expect(calls).toEqual(['reload', 'wait', 'reload']);
  });

  it('a failed navigation is passed on and nothing is waited for', async () => {
    const { page, raw, calls } = fakePage();
    raw.goto.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'));
    waitForStreamedContent(page);
    await expect(page.goto('/')).rejects.toThrow('net::ERR_INTERNET_DISCONNECTED');
    expect(calls).toEqual([]);
  });

  it('a page is patched once', async () => {
    const { page, calls } = fakePage();
    waitForStreamedContent(page);
    waitForStreamedContent(page);
    await page.goto('/');
    expect(calls).toEqual(['goto', 'wait']);
  });

  it('covers every page of a context, open now or opened later', async () => {
    const first = fakePage();
    const later = fakePage();
    const handlers: ((page: Page) => void)[] = [];
    const context = {
      pages: () => [first.page],
      on: (event: string, handler: (page: Page) => void) => {
        expect(event).toBe('page');
        handlers.push(handler);
      },
    } as unknown as BrowserContext;
    waitForStreamedContentIn(context);
    handlers.forEach((h) => h(later.page));
    await first.page.goto('/');
    await later.page.goto('/');
    expect(first.calls).toEqual(['goto', 'wait']);
    expect(later.calls).toEqual(['goto', 'wait']);
  });
});
