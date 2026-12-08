// EZD-207c N1-N5 (vault/plans/EZD-207c.md section 4; AC-EZD-207-5). node:test. Profiles, registry rows, the iPad
// frame rule, the gesture constants and the CPU throttle. Matches numbers and ids, never wording.
// EZD-392: N5 compares main-thread CPU time from one Chrome trace, plain and throttled runs alternated (Q-0743 (b)).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

// R = the iPad CPU throttle rate, 4 (Q-0616 (a)); the test's own literal.
const R = 4;

const config = () => import('../perf.config.mjs');
const registry = () => import('../registry.mjs');
const budgets = () => import('../budgets.mjs');
const check = () => import('../check.mjs');
const pan = () => import('../pan-script.mjs');
const trace = () => import('../trace-tasks.mjs');

describe('EZD-207c perf profiles and gesture', () => {
  test('EZD-207c N1 profiles and config', async () => {
    const { PROFILES, default: cfg } = await config();
    assert.deepEqual(Object.keys(PROFILES), ['desktop', 'ipad', 'ipad-1x', 'ipad-cpu']);
    assert.deepEqual(PROFILES['ipad-cpu'], {
      browser: 'chromium',
      viewport: { width: 1180, height: 820 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      cpuThrottleRate: 1,
      cpuCountScale: R,
    });
    assert.deepEqual(PROFILES['ipad-1x'], {
      browser: 'chromium',
      viewport: { width: 1180, height: 820 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      cpuThrottleRate: R,
    });
    assert.deepEqual(PROFILES.ipad, {
      browser: 'chromium',
      viewport: { width: 1180, height: 820 },
      deviceScaleFactor: 2,
      hasTouch: false,
      isMobile: false,
      cpuThrottleRate: R,
    });
    assert.deepEqual(PROFILES.desktop, {
      browser: 'chromium',
      viewport: { width: 1600, height: 1000 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      cpuThrottleRate: 1,
    });
    assert.equal(cfg.profile, 'desktop');
    assert.equal(cfg.panUrl, '/dev/benchmark-plan');
    assert.equal(cfg.measurements.find((m) => m.id === 'js-size:editor').url, '/dev/benchmark-plan');
    // EZD-235b E1: the two worker rows are configured (13 entries, was 11).
    assert.equal(cfg.measurements.length, 16); // EZD-1996: plus css-size:sign-in; EZD-1998: plus the two field-measure rows
    for (const id of ['long-tasks-worker-job', 'long-tasks-worker-job:ipad']) {
      assert.equal(cfg.measurements.find((m) => m.id === id)?.url, '/dev/perf-probe?inject=worker-job', id);
    }
  });

  test('EZD-207c N2 registry rows', async () => {
    const { MEASUREMENTS } = await registry();
    const { BUDGETS } = await budgets();
    assert.equal(MEASUREMENTS.length, 32); // EZD-1996: plus css-size:sign-in; EZD-1998: plus the two field-measure rows
    const panRows = MEASUREMENTS.filter((m) => m.id.includes('-during-'));
    assert.deepEqual(
      panRows.map((m) => m.id),
      [
        'react-commits-during-pan',
        'react-commits-during-pan:ipad',
        'long-tasks-during-pan',
        'long-tasks-during-pan:ipad',
        'long-tasks-during-load',
        'long-tasks-during-load:ipad',
        'frame-times-during-pan',
        'frame-times-during-pan:ipad',
      ],
    );
    assert.deepEqual(
      panRows.map((m) => m.budget),
      [
        'react-commits.pan',
        'react-commits.pan',
        'long-tasks.pan',
        'long-tasks.pan',
        'long-tasks.load',
        'long-tasks.load',
        'frame.desktop',
        'frame.ipad',
      ],
    );
    panRows.forEach((m, i) => {
      assert.equal(m.status, 'active', m.id);
      assert.equal(m.collector, 'pan', m.id);
      assert.equal(m.profile, i % 2 === 0 ? 'desktop' : i === 7 ? 'ipad' : i === 3 ? 'ipad-cpu' : 'ipad-1x', m.id);
    });
    // EZD-235b E2: the two worker rows sit right after frame-times-during-pan:ipad, on desktop and ipad-1x.
    const WORKER_IDS = ['long-tasks-worker-job', 'long-tasks-worker-job:ipad'];
    const ids = MEASUREMENTS.map((m) => m.id);
    const at = ids.indexOf('frame-times-during-pan:ipad');
    assert.equal(ids[at + 1], WORKER_IDS[0]);
    assert.equal(ids[at + 2], WORKER_IDS[1]);
    const { PROFILES: ALL_PROFILES } = await config();
    WORKER_IDS.forEach((id, k) => {
      const m = MEASUREMENTS.find((x) => x.id === id);
      assert.equal(m.status, 'active', id);
      assert.equal(m.collector, 'worker-job', id);
      assert.equal(m.budget, 'long-tasks.worker-job', id);
      assert.equal(m.profile, k === 0 ? 'desktop' : 'ipad-1x', id);
      assert.ok(Object.hasOwn(ALL_PROFILES, m.profile), `${id} profile ${m.profile}`);
    });
    for (const m of MEASUREMENTS) {
      // EZD-1701: the editor rows carry their profile too.
      if (!panRows.includes(m) && !WORKER_IDS.includes(m.id) && m.collector !== 'editor') assert.equal(m.profile, null, m.id);
      assert.ok(Object.hasOwn(BUDGETS, m.budget), `${m.id} budget ${m.budget}`);
    }
    // EZD-1701: the last pending row is measured on the editor collector.
    assert.equal(MEASUREMENTS.find((m) => m.id === 'draw-calls-per-frame').status, 'active');
  });

  test('EZD-207c N3 iPad frame rule', async () => {
    const { evaluate } = await check();
    const { BUDGETS } = await budgets();
    const row = (id, value, max) => ({
      id,
      budgetId: 'frame.ipad',
      owner: 'EZD-207c',
      value,
      details: { stats: { max } },
    });
    const rows = [
      row('i1', 34.33, 50),
      row('i2', 34.34, 50),
      row('i3', 20, 100),
      row('i4', 20, 100.01),
      row('i5', null, null),
    ];
    const out = evaluate(rows, BUDGETS);
    assert.deepEqual(
      out.rows.map((r) => r.status),
      ['trend', 'trend', 'trend', 'trend', 'trend'],
    );
    assert.deepEqual(
      out.rows.map((r) => r.withinBudget),
      [true, false, true, false, null],
    );
    assert.equal(out.pass, true);
  });

  test('EZD-207c N4 gesture constants', async () => {
    const p = await pan();
    assert.equal(p.STEP_WAIT_MS, 16);
    assert.equal(p.WHEEL_STEPS, 4);
    assert.equal(p.WHEEL_DELTA_PX, 100);
    assert.equal(p.GESTURE_MS, 3008);
    assert.equal(p.PLAN_READY_MS, 30000);
    assert.equal(p.PLAN_POLL_MS, 100);
    assert.equal(p.PLAN_READY_SELECTOR, '[data-testid="plan-canvas"][data-plan-state="ready"]');
  });

  test('EZD-207c N5 throttle slows the page', { timeout: 120000 }, async () => {
    const { applyCpuThrottle, stopTrace } = await pan();
    const { TRACE_CATEGORIES, markTaskCpu } = await trace();
    const browser = await chromium.launch({ headless: true });
    try {
      const work = (name) => {
        performance.mark(name);
        let x = 0;
        for (let i = 0; i < 2e7; i++) x += i % 7;
        return x;
      };
      const ctxA = await browser.newContext();
      const pageA = await ctxA.newPage();
      const ctxB = await browser.newContext();
      const pageB = await ctxB.newPage();
      await applyCpuThrottle(ctxB, pageB, R);
      await pageA.evaluate(work, 'ezd-n5-warm');
      await pageB.evaluate(work, 'ezd-n5-warm');
      await browser.startTracing(undefined, { categories: TRACE_CATEGORIES });
      for (let i = 0; i < 5; i++) {
        await pageA.evaluate(work, 'ezd-n5-a');
        await pageB.evaluate(work, 'ezd-n5-b');
      }
      const events = await stopTrace(browser);
      const med = (xs, label) => {
        assert.equal(xs.length, 5, `${label}: ${xs.length} marked tasks in the trace`);
        assert.ok(
          xs.every((x) => typeof x === 'number'),
          `${label}: a marked task has no CPU time`,
        );
        return [...xs].sort((p, q) => p - q)[2];
      };
      const a = med(markTaskCpu(events, 'ezd-n5-a'), 'plain');
      const b = med(markTaskCpu(events, 'ezd-n5-b'), 'throttled');
      assert.ok(a > 0, `plain CPU median ${a} ms`);
      assert.ok(b >= 2 * a, `throttled CPU median ${b.toFixed(1)} ms vs plain ${a.toFixed(1)} ms`);
    } finally {
      await browser.close();
    }
  });
});
