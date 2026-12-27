// EZD-3140: scripts/conventions/ac-trace.mjs also reads the worker package's tests, and a field-check marker followed
// by a full stop is still a skipped row. Fixture AC ids are assembled at run time so this file names none itself.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCAN_DIRS, skipReason, untracedForTicket } from '../ac-trace.mjs';

const ac = (t, n) => ['AC', 'EZD', t, n].join('-');
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

function fixture(files) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ac-trace-worker-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}

test('EZD-3140: a test under worker/ names its ticket ACs', () => {
  assert.ok(SCAN_DIRS.includes('worker'));
  const root = fixture({
    'vault/tickets/tickets.json': JSON.stringify({ tickets: [{ id: 'EZD-9301', acs: [ac('9301', 1), ac('9301', 2)] }] }),
    'vault/build/state.json': JSON.stringify({ done: [] }),
    'worker/src/a.test.ts': `describe('${ac('9301', 1)}: named in a worker test', () => {});\n`,
  });
  assert.deepEqual(untracedForTicket(root, 'EZD-9301'), [ac('9301', 2)]);
});

test('EZD-3140: a field-check marker with a full stop after it is skipped', () => {
  assert.equal(skipReason('On the Mac, it renders *(field check)*. |'), 'field check');
  assert.equal(skipReason('On the Mac, it renders *(field check)* |'), 'field check');
  assert.equal(skipReason('A sentence that mentions *(field check)* and goes on.'), '');
});
