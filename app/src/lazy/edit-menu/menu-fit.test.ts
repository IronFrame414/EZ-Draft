// EZD-2193 (11 Non-functional requirements "44 px minimum on touch"; flaky-test audit 2026-12-17 T8): the plan's Edit
// menu is fitted again whenever its height changes, so rows that arrive or grow after the first draw never fall below
// the bottom edge. Numbers: the iPad screen of the touch-target test is 1180 x 820; the canvas menu has 9 rows and
// 2 separators (EditMenu.tsx); on touch a row is 44 px (--ez-touch-target), a separator 1 px + 4 px above and below,
// the menu 6 px padding and a 1 px border each side (EditMenu.module.css): 9*44 + 2*9 + 12 + 2 = 428 px.
// AC-EZD-2193-2: the fix, at unit level: the menu is fitted again when its rows grow after the first draw.
import { describe, expect, it } from 'vitest';
import { fitMenuTop, MENU_EDGE, watchMenuFit, type SizeObserverClass } from './menu-fit';

const VIEW = 820;
const TOUCH_MENU = 9 * 44 + 2 * 9 + 12 + 2; // 428
const STATUS_OPEN = TOUCH_MENU + 3 * 44; // Existing, Demo, New under Set status: 560

function fakeObserver() {
  const made: { fire: () => void; observed: Element[]; stopped: boolean }[] = [];
  const Observer: SizeObserverClass = class {
    constructor(onResize: () => void) {
      made.push({ fire: onResize, observed: [], stopped: false });
    }
    observe(el: Element) {
      made.at(-1)!.observed.push(el);
    }
    disconnect() {
      made.at(-1)!.stopped = true;
    }
  };
  return { Observer, made };
}

describe('EZD-2193 fitMenuTop', () => {
  it('opens at the press point when the whole menu fits below it', () => {
    expect(fitMenuTop(100, TOUCH_MENU, VIEW)).toBe(100);
  });
  it('moves up just enough to keep 8 px below the last row', () => {
    expect(fitMenuTop(700, TOUCH_MENU, VIEW)).toBe(820 - 8 - 428);
  });
  it('never goes above 8 px from the top', () => {
    expect(fitMenuTop(700, 900, VIEW)).toBe(MENU_EDGE);
  });
});

describe('EZD-2193 watchMenuFit', () => {
  it('fits again when the rows grow after the first draw (late 44 px rows), and when a sub-menu opens', () => {
    // First drawn before the touch rows are in effect: 9 rows of 28 px.
    const el = { offsetHeight: 9 * 28 + 2 * 9 + 12 + 2 } as Element & { offsetHeight: number };
    const tops: number[] = [];
    const { Observer, made } = fakeObserver();
    const stop = watchMenuFit(el, 700, (t) => tops.push(t), { viewHeight: () => VIEW, Observer });
    expect(made).toHaveLength(1);
    expect(made[0]!.observed).toEqual([el]);
    expect(tops).toEqual([820 - 8 - 284]);

    el.offsetHeight = TOUCH_MENU;
    made[0]!.fire();
    expect(tops.at(-1)).toBe(384);
    expect(tops.at(-1)! + TOUCH_MENU).toBeLessThanOrEqual(VIEW - 8);

    el.offsetHeight = STATUS_OPEN;
    made[0]!.fire();
    expect(tops.at(-1)).toBe(252);
    expect(tops.at(-1)! + STATUS_OPEN).toBeLessThanOrEqual(VIEW - 8);

    stop();
    expect(made[0]!.stopped).toBe(true);
  });

  it('a press point near the top keeps the menu there as it grows', () => {
    const el = { offsetHeight: 284 } as Element & { offsetHeight: number };
    const tops: number[] = [];
    const { Observer, made } = fakeObserver();
    watchMenuFit(el, 120, (t) => tops.push(t), { viewHeight: () => VIEW, Observer });
    el.offsetHeight = TOUCH_MENU;
    made[0]!.fire();
    expect(tops).toEqual([120, 120]);
  });

  it('without a size observer it still fits once', () => {
    const el = { offsetHeight: TOUCH_MENU } as Element & { offsetHeight: number };
    const tops: number[] = [];
    const stop = watchMenuFit(el, 700, (t) => tops.push(t), {
      viewHeight: () => VIEW,
      Observer: undefined,
    });
    expect(tops).toEqual([384]);
    stop();
  });
});
