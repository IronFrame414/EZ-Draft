// EZD-2212 (AC-EZD-2212-3; CLAUDE.md rule 11; Q-0814): the room under the editor first-load limit was made by moving
// code, never by raising a limit. The editor's limits keep the values their sources give: EZD-2080 R1's 480,000
// compressed bytes (app/e2e/ezd-2080-editor-room.spec.ts, EDITOR_ROOM_LIMIT) and 11 Budgets "editor before its lazy
// parts" 500 KB; the other download budgets keep the 11 Budgets Download size numbers (Q-0071 (a): 1 KB = 1,000
// bytes; Q-0586: projects settings 300 KB). R1 is still a plain test, not skipped or marked to fail.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUDGETS } from '../budgets.mjs';

const R1_SPEC = fileURLToPath(new URL('../../../app/e2e/ezd-2080-editor-room.spec.ts', import.meta.url));

describe('EZD-2212 no limit or budget raised', () => {
  test('AC-EZD-2212-3 EDITOR_ROOM_LIMIT stays 480,000 and EZD-2080 R1 still runs and checks it', () => {
    const text = readFileSync(R1_SPEC, 'utf8');
    assert.match(text, /^const EDITOR_ROOM_LIMIT = 480_000;$/m);
    assert.match(text, /\btest\(\s*'EZD-2080 R1 /);
    assert.match(text, /toBeLessThanOrEqual\(EDITOR_ROOM_LIMIT\)/);
    assert.doesNotMatch(text, /test\.(skip|fixme|fail)\b/);
    assert.doesNotMatch(text, /test\.describe\.(skip|fixme)\b/);
  });

  test('AC-EZD-2212-3 the editor budget stays 500,000 bytes and the spec download budgets keep their values', () => {
    const expected = {
      'download.editor': 500_000,
      'download.projects-settings': 300_000,
      'download.client-link': 200_000,
      'download.field-pack': 200_000,
      'download.sign-in': 200_000,
    };
    for (const [id, value] of Object.entries(expected)) {
      assert.equal(BUDGETS[id]?.kind, 'gate', id);
      assert.equal(BUDGETS[id]?.unit, 'bytes', id);
      assert.equal(BUDGETS[id]?.value, value, id);
    }
  });
});
