// EZD-2203 (AC-EZD-2203-1, AC-EZD-2203-2): expectTouchTargets judges a region only once the page's stylesheets have
// loaded and whatever lies over its controls has stopped moving. On the iPad the Cabinets screen (loaded on demand)
// drew its run header before its seven stylesheets had arrived: unstyled, at the canvas top under the edit bar, it held
// still for more than two frames, so EZD-2092's wait passed and the four header controls read "covered at center by
// edit-bar / plan-input"; the last sheet applied about 180 ms later and moved the header 92 px down
// (vault/build/assumptions/EZD-2203.md). S1 is that case in small: a stylesheet added after the page loaded, as the
// screen's chunk adds its own, served late, moves the control out from under a bar. Sizes: 11 Accessibility and
// input (44 px). The page is local HTML in a real browser (openLocalBrowser, EZD-2067); the late stylesheet is served
// by the page's own route, so no server is called.
import type { Page, Route } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openLocalBrowser } from './local-browser';
import { expectTouchTargets } from './touch-targets';

const local = await openLocalBrowser();

// The bar sits over the top of the page, as the tablet edit bar sits over the canvas top. Unstyled, the control
// starts at the top (under the bar); the late sheet gives the region a 100 px top padding, which puts it below.
const BAR =
  '<div data-testid="edit-bar" style="position:absolute;left:0;top:0;width:400px;height:60px;' +
  'background:#fff;z-index:1">Edit</div>';
const page = (body: string) =>
  `<!doctype html><html><body style="margin:0"><style>button{box-sizing:border-box;margin:0;padding:0;` +
  `border:0;width:44px;height:44px;display:block}</style>${BAR}<div id="root">${body}</div></body></html>`;
const SHEET_URL = 'http://ezd-2203.invalid/screen.css';
const SHEET = '#root{padding-top:100px}';

describe('EZD-2203 expectTouchTargets waits for late stylesheets and for what lies over a control', () => {
  let tab: Page;

  beforeAll(async () => {
    tab = await local.browser.newPage({ viewport: { width: 400, height: 300 } });
  });

  afterAll(async () => {
    await local.close();
  });

  // The page's own route serves the sheet after `delayMs`, or never when delayMs is null.
  const serveSheet = async (delayMs: number | null) => {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await tab.route(SHEET_URL, async (route: Route) => {
      if (delayMs === null) return;
      await new Promise((r) => setTimeout(r, delayMs));
      await route
        .fulfill({ status: 200, contentType: 'text/css', body: SHEET })
        .catch(() => undefined);
    });
  };
  // As a chunk loaded on demand does: the screen is drawn, then its stylesheet link is added.
  const addSheetLater = () =>
    tab.evaluate((href) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }, SHEET_URL);

  test('S1 AC-EZD-2203-1, AC-EZD-2203-2 a control drawn under a bar before its stylesheet arrives is judged once the sheet has moved it out', async () => {
    await serveSheet(600);
    await tab.setContent(page('<button>Go</button>'));
    await addSheetLater();
    // Without the sheet the control sits under the bar: this is the wrong result the check gave before EZD-2203.
    expect(
      await tab.evaluate(() => document.elementFromPoint(22, 22)?.getAttribute('data-testid')),
    ).toBe('edit-bar');
    expect(await expectTouchTargets(tab, tab.locator('#root'))).toBe(1);
    // The sheet had applied when it was judged.
    expect(
      await tab.evaluate(() => document.querySelector('button')!.getBoundingClientRect().top),
    ).toBe(100);
  });

  test('S2 AC-EZD-2203-2 a control that stays under the bar after the sheet has loaded still fails as covered', async () => {
    await serveSheet(300);
    // The control's own place is under the bar (left 0, top 10); the sheet does not move it, as its style wins.
    await tab.setContent(page('<button style="position:absolute;left:0;top:10px">Go</button>'));
    await addSheetLater();
    await expect(expectTouchTargets(tab, tab.locator('#root'))).rejects.toThrow(
      /BUTTON \\?"Go\\?" covered at center 44x44 by DIV \[data-testid=\\?"edit-bar\\?"\] \\?"Edit\\?" at 22,32/,
    );
  });

  test('S3 AC-EZD-2203-2 a stylesheet that never loads fails after the bounded wait and says so', async () => {
    await serveSheet(null);
    await tab.setContent(page('<button>Go</button>'));
    await addSheetLater();
    const t0 = performance.now();
    await expect(expectTouchTargets(tab, tab.locator('#root'), { settleMs: 300 })).rejects.toThrow(
      /touch targets: the region did not stop moving within 300 ms \(0 running animations, boxes steady on the last two frames, 1 stylesheet still loading\)/,
    );
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  test('S4 AC-EZD-2203-2 a cover moved off a control by script, with no animation, is waited for; then the control passes', async () => {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    // The control is still; only the bar moves, 2 px a frame upwards and off the page, by script.
    await tab.setContent(
      page('<button style="position:absolute;left:100px;top:20px">Go</button>') +
        '<script>const bar=document.querySelector("[data-testid=edit-bar]");let y=0;' +
        'const step=()=>{y-=2;bar.style.top=y+"px";if(y>-80)requestAnimationFrame(step)};' +
        'requestAnimationFrame(step)</script>',
    );
    expect(await expectTouchTargets(tab, tab.locator('#root'))).toBe(1);
  });

  test('S5 AC-EZD-2203-2 the 44 px rule holds after the sheet has loaded: a 43 px control fails', async () => {
    await serveSheet(300);
    await tab.setContent(page('<button style="height:43px">Go</button>'));
    await addSheetLater();
    await expect(expectTouchTargets(tab, tab.locator('#root'))).rejects.toThrow(
      /Go.{1,3} tap area 44x43/,
    );
  });
});
