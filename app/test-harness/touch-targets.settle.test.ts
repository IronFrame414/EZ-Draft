// EZD-2092 (AC-EZD-2092-1, AC-EZD-2092-2, AC-EZD-2092-3): expectTouchTargets judges a region only after it has stopped moving, with a
// bounded wait, and its "covered at center" and "outside viewport" messages say what was found. Sizes: 11
// Accessibility and input (44 px). The page is local HTML in a real browser (openLocalBrowser, EZD-2067); no
// server is called.
// AC-EZD-2092-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file with
// test-harness/touch-targets.test.ts, whose 44 px cases are unchanged, so a wait that broke the rule or a message
// that lost its detail turns the gate red.
import type { Page } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openLocalBrowser } from './local-browser';
import { expectTouchTargets, TOUCH_TARGET_SETTLE_MS } from './touch-targets';

const local = await openLocalBrowser();

const page = (body: string) =>
  `<!doctype html><html><body style="margin:0"><style>button{position:absolute;left:100px;top:100px;` +
  `box-sizing:border-box;margin:0;padding:0;border:0;width:44px;height:44px}</style>` +
  `<div id="root">${body}</div></body></html>`;

describe('EZD-2092 expectTouchTargets waits for the region to stop moving', () => {
  let tab: Page;

  beforeAll(async () => {
    tab = await local.browser.newPage({ viewport: { width: 400, height: 300 } });
  });

  afterAll(async () => {
    await local.close();
  });

  const check = async (body: string, settleMs?: number) => {
    await tab.setContent(page(body));
    return expectTouchTargets(
      tab,
      tab.locator('#root'),
      settleMs === undefined ? {} : { settleMs },
    );
  };

  test('S1 AC-EZD-2092-1, AC-EZD-2092-3 a control that slides in from off screen (CSS animation) is judged after it settles', async () => {
    // It starts 300 px left of its place (left edge at -200, outside the viewport) and ends at 100,100.
    const slide =
      '<style>@keyframes in{from{transform:translateX(-300px)}to{transform:none}}' +
      '#menu{animation:in 400ms linear both}</style>';
    expect(await check(`${slide}<div id="menu"><button>Go</button></div>`)).toBe(1);
  });

  test('S2 a control whose holder (outside the region) slides in is judged after it settles', async () => {
    const slide =
      '<style>@keyframes in{from{transform:translateY(400px)}to{transform:none}}' +
      'body{animation:in 400ms linear both}</style>';
    expect(await check(`${slide}<button>Go</button>`)).toBe(1);
  });

  test('S3 a control moved into place by script, with no animation, is judged after it settles', async () => {
    const move =
      '<button id="b" style="left:-200px">Go</button><script>' +
      'const b=document.getElementById("b");const t0=performance.now();' +
      'const step=()=>{const k=Math.min(1,(performance.now()-t0)/400);b.style.left=(-200+300*k)+"px";' +
      'if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)</script>';
    expect(await check(move)).toBe(1);
  });

  test('S4 a notice fading out over a control is waited for; once gone the control passes', async () => {
    const notice =
      '<style>@keyframes out{from{opacity:1}to{opacity:0;visibility:hidden}}' +
      '#n{position:absolute;left:0;top:90px;width:400px;height:60px;background:#fff;' +
      'animation:out 400ms linear both}</style>';
    // The notice sits outside the region that is checked, as a toast does.
    await tab.setContent(
      page('<button>Go</button>').replace('</body>', `${notice}<div id="n">Saved</div></body>`),
    );
    expect(await expectTouchTargets(tab, tab.locator('#root'))).toBe(1);
  });

  test('S5 AC-EZD-2092-2, AC-EZD-2092-3 a control really covered by another element still fails, and the message names the cover', async () => {
    const cover =
      '<div data-testid="notice" style="position:absolute;left:0;top:110px;width:400px;height:50px;' +
      'background:#fff">Saved</div>';
    await expect(check(`<button>Go</button>${cover}`)).rejects.toThrow(
      /BUTTON \\?"Go\\?" covered at center 44x44 by DIV \[data-testid=\\?"notice\\?"\] \\?"Saved\\?" at 122,122/,
    );
  });

  test('S6 AC-EZD-2092-2 the cover is named by its label when it has no test id, and by its tag alone otherwise', async () => {
    const cover = (attrs: string) =>
      `<div ${attrs} style="position:absolute;left:0;top:110px;width:400px;height:50px;background:#fff"></div>`;
    await expect(check(`<button>Go</button>${cover('aria-label="Loading"')}`)).rejects.toThrow(
      /covered at center 44x44 by DIV \\?"Loading\\?" at 122,122/,
    );
    await expect(check(`<button>Go</button>${cover('')}`)).rejects.toThrow(
      /covered at center 44x44 by DIV at 122,122/,
    );
  });

  test('S7 AC-EZD-2092-2 a control that rests outside the viewport fails with its box and the viewport size', async () => {
    await expect(check('<button style="left:380px;top:280px">Go</button>')).rejects.toThrow(
      /BUTTON \\?"Go\\?" outside viewport 44x44 box left 380 top 280 right 424 bottom 324, viewport 400x300/,
    );
  });

  test('S8 AC-EZD-2092-1 a region that never settles fails after the bounded wait with a clear message', async () => {
    const forever =
      '<style>@keyframes in{from{transform:translateX(-300px)}to{transform:none}}' +
      '#menu{animation:in 60s linear both}</style>';
    const t0 = performance.now();
    await expect(check(`${forever}<div id="menu"><button>Go</button></div>`, 300)).rejects.toThrow(
      /touch targets: the region did not stop moving within 300 ms \(1 running animation, boxes still changing/,
    );
    // Bounded: it gave up near 300 ms, far short of the 60 s the animation runs.
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  test('S9 the default bounded wait is 5 s', () => {
    expect(TOUCH_TARGET_SETTLE_MS).toBe(5000);
  });

  test('S10 a spinner that turns forever beside the controls does not hold the check', async () => {
    const spin =
      '<style>@keyframes spin{to{transform:rotate(360deg)}}#s{position:absolute;left:10px;top:10px;' +
      'width:20px;height:20px;animation:spin 1s linear infinite}</style><div id="s"></div>';
    expect(await check(`${spin}<button>Go</button>`, 1000)).toBe(1);
  });

  test('S11 AC-EZD-2092-3 the 44 px rule holds after the wait: a 43 px control that slides in fails', async () => {
    const slide =
      '<style>@keyframes in{from{transform:translateX(-300px)}to{transform:none}}' +
      '#menu{animation:in 300ms linear both}</style>';
    await expect(
      check(`${slide}<div id="menu"><button style="height:43px">Go</button></div>`),
    ).rejects.toThrow(/Go.{1,3} tap area 44x43/);
  });
});
