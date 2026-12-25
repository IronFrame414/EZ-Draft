// Lane choice and step lines of the local gate (scripts/local-gate.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickLane, stepResults } from '../../local-gate.mjs';

test('the highest configured lane no running ticket holds is used', () => {
  const state = { running: { 'EZD-1': { lane: 4 }, 'EZD-2': { lane: 2 } } };
  assert.deepEqual(pickLane({ env: {}, config: { lanes: [1, 2, 3, 4] }, state }), { lane: 3 });
});

test('lane 0 is never used: not from the config, not by request', () => {
  assert.match(pickLane({ env: {}, config: { lanes: [0] }, state: {} }).error, /no free lane/);
  assert.match(pickLane({ env: { EZD_LOCAL_GATE_LANE: '0' }, config: { lanes: [1] }, state: {} }).error, /lane 0 uses port 3000/);
});

test('every lane held by a running ticket: no lane, the run does not start', () => {
  const state = { running: { a: { lane: 1 }, b: { lane: 2 } } };
  assert.match(pickLane({ env: {}, config: { lanes: [1, 2] }, state }).error, /no free lane: lanes 1, 2/);
});

test('a requested lane wins', () => {
  assert.deepEqual(pickLane({ env: { EZD_LOCAL_GATE_LANE: '2' }, config: { lanes: [1, 2, 3] }, state: {} }), { lane: 2 });
});

test('step lines of the check are read in order with result and seconds', () => {
  const out = 'ok   install (12s)\ndatabase: restored\nok   database (30s)\nFAIL e2e (900s)\nCHECK FAIL at e2e after 950s; details: x\n';
  assert.deepEqual(stepResults(out), [
    { step: 'install', ok: true, secs: 12 },
    { step: 'database', ok: true, secs: 30 },
    { step: 'e2e', ok: false, secs: 900 },
  ]);
});
