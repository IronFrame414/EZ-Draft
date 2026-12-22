// EZD-2213 (AC-EZD-2213-3): expectTouchTargets can scroll its region into view itself (`scrollIntoView`), in the same
// browser call as the check, so a list checked row by row costs one call per row instead of two (the EZD-2003
// Cabinets item picker checks about 145 rows). The check is the same: a control off screen fails, the same control
// scrolled into view passes. Sizes: 11 Accessibility and input (44 px). Local HTML in a real browser
// (openLocalBrowser, EZD-2067); no server is called.
import type { Page } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openLocalBrowser } from './local-browser';
import { expectTouchTargets } from './touch-targets';

const local = await openLocalBrowser();

// A 44 x 44 button inside a row 1,000 px down a 2,000 px page, below a 300 px viewport.
const PAGE =
  '<!doctype html><html><body style="margin:0;height:2000px">' +
  '<div id="row" style="position:absolute;left:0;top:1000px;width:200px;height:60px">' +
  '<button style="margin:8px;padding:0;border:0;width:44px;height:44px">Go</button></div></body></html>';

describe('EZD-2213 expectTouchTargets scrolls its region into view when asked', () => {
  let tab: Page;

  beforeAll(async () => {
    tab = await local.browser.newPage({ viewport: { width: 400, height: 300 } });
  });

  afterAll(async () => {
    await local.close();
  });

  test('without scrollIntoView a row below the screen fails as outside the viewport', async () => {
    await tab.setContent(PAGE);
    await expect(expectTouchTargets(tab, tab.locator('#row'))).rejects.toThrow(/outside viewport/);
  });

  test('with scrollIntoView the row is scrolled into view, then checked: one control of 44 px', async () => {
    await tab.setContent(PAGE);
    expect(
      await expectTouchTargets(tab, tab.locator('#row'), {
        scrollIntoView: { block: 'center', inline: 'nearest' },
      }),
    ).toBe(1);
    const top = await tab.locator('#row').evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + 60).toBeLessThanOrEqual(300);
  });
});
