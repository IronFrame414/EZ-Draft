// EZD-2067 (AC-EZD-2067-3, AC-EZD-2067-2): the touch-target harness test's browser life (start, measure, close) holds
// 10 times in a row with one busy process per core, as timing/ezd-2054-load.test.ts does. Expected values: 44 px
// passes and 43 px fails (11 Accessibility and input), and Vitest's 10 s hook limit, which the old afterAll missed.
// AC-EZD-2067-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file with
// test-harness/touch-targets.test.ts and test-harness/local-browser.test.ts, so a browser start or close that fails
// under load turns the gate red.
import type { ChildProcess } from 'node:child_process';
import { cpus } from 'node:os';
import { describe, expect, it } from 'vitest';
import { startCpuHogs } from './bounded-child.mjs';
import { openLocalBrowser } from '../local-browser';
import { expectTouchTargets } from '../touch-targets';

const HOOK_LIMIT_MS = 10_000;

const page = (w: number, h: number) =>
  `<!doctype html><html><body style="margin:0"><div id="root"><button style="position:absolute;left:100px;` +
  `top:100px;box-sizing:border-box;margin:0;padding:0;border:0;width:${w}px;height:${h}px">Go</button></div>` +
  `</body></html>`;

describe('EZD-2067 the touch-target browser under load', () => {
  it('AC-EZD-2067-3 start, measure and close pass 10 times in a row with every core busy', async () => {
    // Busy processes, one per core, stand in for other lanes' gates. Each is stopped by its own pid.
    // EZD-2224: the shared helper (bounded-child.mjs); each one also ends by itself once this process is gone.
    // AC-EZD-2224-4: the same cpus().length helpers and the same assertions as before.
    const hogs: ChildProcess[] = startCpuHogs(cpus().length);
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      for (let round = 1; round <= 10; round++) {
        const local = await openLocalBrowser();
        try {
          const tab = await local.browser.newPage({ viewport: { width: 400, height: 300 } });
          const check = async (w: number, h: number) => {
            await tab.setContent(page(w, h));
            return expectTouchTargets(tab, tab.locator('#root'));
          };
          expect(await check(44, 44), `round ${round}`).toBe(1);
          // AC-EZD-2067-2: a real miss still fails while the Mac is busy.
          await expect(check(44, 43), `round ${round}`).rejects.toThrow(/Go.{1,3} tap area 44x43/);
          await expect(check(43, 44), `round ${round}`).rejects.toThrow(/Go.{1,3} tap area 43x44/);
        } finally {
          const t0 = performance.now();
          await local.close();
          expect(performance.now() - t0, `close, round ${round}`).toBeLessThan(HOOK_LIMIT_MS);
        }
      }
    } finally {
      for (const hog of hogs) hog.kill();
    }
  }, 120000);
});
