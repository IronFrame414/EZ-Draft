// EZD-2100 (AC-EZD-2100-2 "The download.client-link budget stays 200,000 bytes and is not raised"; 11 Budgets
// Download size "client link 200 KB"; Q-0814 "Never raise a budget to pass"): the client link row is still measured
// at its own page against the 200,000-byte gate budget. The measured size (at most 192,000) is proved at the real
// page in app/e2e/ezd-2100-client-room.spec.ts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGETS } from '../budgets.mjs';
import { MEASUREMENTS } from '../registry.mjs';
import cfg from '../perf.config.mjs';

describe('EZD-2100 client link budget', () => {
  test('AC-EZD-2100-2 download.client-link is a 200,000-byte gate budget', () => {
    const b = BUDGETS['download.client-link'];
    assert.equal(b.value, 200_000);
    assert.equal(b.kind, 'gate');
    assert.equal(b.unit, 'bytes');
  });

  test('AC-EZD-2100-2 js-size:client-link is active, measured at the client link page against that budget', () => {
    const row = MEASUREMENTS.find((r) => r.id === 'js-size:client-link');
    assert.ok(row);
    assert.equal(row.budget, 'download.client-link');
    assert.equal(row.status, 'active');
    const m = cfg.measurements.find((x) => x.id === 'js-size:client-link');
    assert.ok(m);
    assert.equal(m.url, '/c/not-a-token');
  });
});
