// EZD-2067 (AC-EZD-2067-1): the harness browser's close is bounded. Expected values: the 3 s grace time and
// Vitest's 10 s hook limit (the limit the old afterAll missed: "Hook timed out in 10000ms").
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { CLOSE_GRACE_MS, openLocalBrowser } from './local-browser';

const HOOK_LIMIT_MS = 10_000;
const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

const gone = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

describe('EZD-2067 openLocalBrowser', () => {
  test('L1 the grace time is 3 s, inside the 10 s hook limit', () => {
    expect(CLOSE_GRACE_MS).toBe(3000);
    expect(CLOSE_GRACE_MS).toBeLessThan(HOOK_LIMIT_MS);
  });

  test('L2 a browser that closes by itself is closed, and its process is gone', async () => {
    const local = await openLocalBrowser();
    const tab = await local.browser.newPage();
    await tab.setContent('<p id="p">ok</p>');
    expect(await tab.locator('#p').textContent()).toBe('ok');
    expect(await local.close()).toBe('closed');
    await local.exited;
    expect(gone(local.pid)).toBe(true);
  });

  test('L3 a browser whose close never finishes is stopped after the grace time, without waiting for it', async () => {
    const local = await openLocalBrowser({ graceMs: 200, politeClose: () => new Promise(() => {}) });
    const t0 = performance.now();
    expect(await local.close()).toBe('stopped');
    const ms = performance.now() - t0;
    expect(ms).toBeGreaterThanOrEqual(200);
    expect(ms).toBeLessThan(HOOK_LIMIT_MS);
    await local.exited;
    expect(gone(local.pid)).toBe(true);
  });

  test('L4 a close that fails is stopped the same way', async () => {
    const local = await openLocalBrowser({
      graceMs: 200,
      politeClose: () => Promise.reject(new Error('close failed')),
    });
    expect(await local.close()).toBe('stopped');
    await local.exited;
    expect(gone(local.pid)).toBe(true);
  });

  test('L5 close can be called twice and gives the same answer', async () => {
    const local = await openLocalBrowser();
    const [a, b] = await Promise.all([local.close(), local.close()]);
    expect(a).toBe('closed');
    expect(b).toBe('closed');
  });
});

describe('EZD-2067 who starts and closes the browser', () => {
  test('S1 the touch-target harness test starts no browser in a hook and never awaits browser.close()', () => {
    const src = read('test-harness/touch-targets.test.ts');
    expect(src).toContain('const local = await openLocalBrowser();');
    expect(src).toContain('await local.close();');
    expect(src).not.toMatch(/chromium\s*\.\s*launch/);
    expect(src).not.toMatch(/browser\s*\.\s*close\s*\(/);
    // No hook or test time limit is set in the file (AC-EZD-2067-1: none is raised).
    expect(src).not.toMatch(/hookTimeout|testTimeout|setConfig|timeout\s*:/);
    expect(src).not.toMatch(/\},\s*\d[\d_]*\s*\)\s*;/);
  });

  test('S2 the iPad touch-target e2e checks use the browser Playwright owns: their setup starts and closes none', () => {
    const files = [
      'test-harness/touch-targets.ts',
      'test-harness/e2e/test.ts',
      'e2e/ezd-1980-ipad-touch-targets.spec.ts',
      'e2e/ezd-2003-ipad-touch-targets.spec.ts',
      'e2e/ezd-2031-ipad-upright.spec.ts',
      'e2e/assistant-preview.spec.ts',
    ];
    for (const file of files) {
      const src = read(file);
      expect(src, file).not.toMatch(/chromium\s*\.\s*(launch|connect)/);
      expect(src, file).not.toMatch(/browser\s*\.\s*close\s*\(/);
    }
  });
});
