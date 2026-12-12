// EZD-014c section 3 (vault/plans/EZD-014c.md): the 44 px touch-target check, reused by EZD-015 and EZD-1708.
// 11 Accessibility and input (44 px). No import.meta, no __dirname (lesson L-017).
import { expect, type Locator, type Page } from '@playwright/test';

export const TOUCH_TARGET_SELECTOR =
  'button, a[href], input, select, textarea, [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"])';

// EZD-2092: the longest the check waits for the region to stop moving before it fails.
export const TOUCH_TARGET_SETTLE_MS = 5000;

export interface TouchTargetOptions {
  // The bounded wait for the region to stop moving, in ms (TOUCH_TARGET_SETTLE_MS when left out).
  settleMs?: number;
}

export async function expectTouchTargets(
  page: Page,
  root: Locator,
  options: TouchTargetOptions = {},
): Promise<number> {
  void page;
  const settleMs = options.settleMs ?? TOUCH_TARGET_SETTLE_MS;
  const result = await root.evaluate(
    async (rootEl, { selector, settleMs }) => {
      // EZD-2092: a menu or dialog still moving into place, or a notice still fading over a control, read as
      // "outside viewport" or "covered" when measured once. The region is judged only after it has stopped
      // moving: no running animation or transition in it (or on an element that holds it, or on whatever lies
      // over a control's center), and the same boxes on two frames in a row. An animation that repeats forever (a
      // spinner) can never end and is not waited for; the boxes still have to hold still.
      const snapshot = (): { boxes: string; running: number } => {
        const controls = Array.from(rootEl.querySelectorAll(selector));
        const covers: Element[] = [];
        const boxes = [rootEl, ...controls]
          .map((el) => {
            const r = el.getBoundingClientRect();
            if (el !== rootEl && r.width > 0 && r.height > 0) {
              const found = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (found !== null && !el.contains(found)) covers.push(found);
            }
            return `${r.left},${r.top},${r.width},${r.height}`;
          })
          .join(';');
        const running = document.getAnimations().filter((a) => {
          if (a.playState !== 'running') return false;
          const effect = a.effect;
          if (!(effect instanceof KeyframeEffect) || effect.target === null) return false;
          if (effect.getComputedTiming().iterations === Infinity) return false;
          const target = effect.target;
          return (
            rootEl.contains(target) ||
            target.contains(rootEl) ||
            covers.some((c) => target.contains(c))
          );
        }).length;
        return { boxes, running };
      };
      // The next frame; a timer stands in when the page draws no frames (a tab in the background).
      const nextFrame = (): Promise<void> =>
        new Promise((resolve) => {
          const timer = setTimeout(resolve, 100);
          requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      const start = performance.now();
      let last = snapshot();
      for (;;) {
        await nextFrame();
        const now = snapshot();
        if (last.running === 0 && now.running === 0 && last.boxes === now.boxes) break;
        if (performance.now() - start >= settleMs) {
          return {
            failures: [],
            checked: 0,
            unsettled:
              `the region did not stop moving within ${settleMs} ms ` +
              `(${now.running} running animation${now.running === 1 ? '' : 's'}, boxes ` +
              `${last.boxes === now.boxes ? 'steady' : 'still changing'} on the last two frames)`,
          };
        }
        last = now;
      }
      const failures: string[] = [];
      let checked = 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const hitAt = (el: Element, x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= w || y >= h) return false;
        const found = document.elementFromPoint(x, y);
        return found !== null && el.contains(found);
      };
      // EZD-1936: Chromium's elementFromPoint tests a 1 px box that starts at the point, so a point up to 1 px
      // left of or above an element still finds it. Counting whole steps from the center, a real 43 px target
      // then measured 44 whenever its center fell on a half pixel. The length is therefore measured to the edge:
      // from the first to the last point that finds the element along the line, to 1/64 px (the browser's layout
      // step). A 43 px target gives at most 43 63/64; a 44 px one gives 44 or more, also when its neighbors touch
      // it.
      const STEP = 1 / 64;
      // The farthest distance from the center, in direction (dx, dy), at which the point still finds the
      // element; 100 when it does so for the whole 100 px walked (the cap of this check, as before).
      const edge = (el: Element, cx: number, cy: number, dx: number, dy: number): number => {
        let k = 0;
        while (k < 100 && hitAt(el, cx + dx * (k + 1), cy + dy * (k + 1))) k++;
        if (k === 100) return k;
        let lo = 0;
        let hi = 64;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (hitAt(el, cx + dx * (k + mid * STEP), cy + dy * (k + mid * STEP))) lo = mid;
          else hi = mid;
        }
        return k + lo * STEP;
      };
      // The tappable length through the center along one axis, in whole px (at most 201).
      const extent = (el: Element, cx: number, cy: number, ax: number, ay: number): number => {
        const c = ax === 1 ? cx : cy;
        const size = ax === 1 ? w : h;
        const before = edge(el, cx, cy, -ax, -ay);
        const after = edge(el, cx, cy, ax, ay);
        let length = before + after + STEP;
        // At the start of the viewport there is no point 1 px before the element to find it from, and
        // elementFromPoint finds nothing in the viewport's last half pixel (it rounds the point). A run that the
        // viewport ends is counted as it would be anywhere else on the page.
        if (before < 100 && c - before - STEP < 0) length += 1 - STEP;
        if (after < 100 && Math.round(c + after + STEP) >= size)
          length += size - (c + after + STEP);
        return Math.min(201, Math.floor(length + STEP / 2));
      };
      for (const el of Array.from(rootEl.querySelectorAll(selector))) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || r.width <= 0 || r.height <= 0) {
          continue;
        }
        checked++;
        const name = el.getAttribute('aria-label') || (el.textContent ?? '').trim().slice(0, 20);
        const label = (reason: string, hh: number, vv: number): string =>
          `${el.tagName} "${name}" ${reason} ${hh}x${vv}`;
        const px = (n: number): number => Math.round(n * 100) / 100;
        if (r.left < 0 || r.top < 0 || r.right > w || r.bottom > h) {
          // EZD-2092: the box and the viewport, so the message shows which edge the control is past.
          failures.push(
            `${label('outside viewport', Math.round(r.width), Math.round(r.height))} box left ${px(r.left)} ` +
              `top ${px(r.top)} right ${px(r.right)} bottom ${px(r.bottom)}, viewport ${w}x${h}`,
          );
          continue;
        }
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (!hitAt(el, cx, cy)) {
          // EZD-2092: name what was found at the center point (tag, test id, label).
          const found = document.elementFromPoint(cx, cy);
          let by = 'nothing';
          if (found !== null) {
            const testId = found.getAttribute('data-testid');
            const foundName =
              found.getAttribute('aria-label') || (found.textContent ?? '').trim().slice(0, 20);
            by =
              found.tagName +
              (testId ? ` [data-testid="${testId}"]` : '') +
              (foundName ? ` "${foundName}"` : '');
          }
          failures.push(
            `${label('covered at center', Math.round(r.width), Math.round(r.height))} by ${by} ` +
              `at ${px(cx)},${px(cy)}`,
          );
          continue;
        }
        const hh = extent(el, cx, cy, 1, 0);
        const vv = extent(el, cx, cy, 0, 1);
        if (hh < 44 || vv < 44) failures.push(label('tap area', hh, vv));
      }
      return { failures, checked, unsettled: '' };
    },
    { selector: TOUCH_TARGET_SELECTOR, settleMs },
  );
  if (result.unsettled) throw new Error(`touch targets: ${result.unsettled}`);
  expect(result.failures, 'touch targets').toEqual([]);
  return result.checked;
}
