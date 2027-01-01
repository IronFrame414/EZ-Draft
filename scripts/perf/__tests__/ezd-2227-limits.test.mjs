// EZD-2227 (AC-EZD-2227-3; CLAUDE.md rule 11; Q-0814): the room under the editor first-load limit is made by moving
// code (the drawing layer's body to lazy/drawing-layer), never by raising a limit or loosening a size test. The
// editor's limits keep the values their sources give: EZD-2080 R1's 480,000 compressed bytes
// (app/e2e/ezd-2080-editor-room.spec.ts, EDITOR_ROOM_LIMIT) and 11 Budgets "editor before its lazy parts" 500 KB; the
// other download budgets keep the 11 Budgets Download size numbers (Q-0071 (a): 1 KB = 1,000 bytes; Q-0586: projects
// settings 300 KB). The size tests R1, EZD-2212 M1 and EZD-2227 M1 are plain tests, not skipped or marked to fail.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUDGETS } from '../budgets.mjs';

const spec = (name) => readFileSync(fileURLToPath(new URL(`../../../app/e2e/${name}`, import.meta.url)), 'utf8');

describe('EZD-2227 no limit or budget raised', () => {
  test('AC-EZD-2227-3 EDITOR_ROOM_LIMIT stays 480,000 and EZD-2080 R1 still checks it', () => {
    const text = spec('ezd-2080-editor-room.spec.ts');
    assert.match(text, /^const EDITOR_ROOM_LIMIT = 480_000;$/m);
    assert.match(text, /\btest\(\s*'EZD-2080 R1 /);
    assert.match(text, /toBeLessThanOrEqual\(EDITOR_ROOM_LIMIT\)/);
  });

  test('AC-EZD-2227-3 the editor size tests are not skipped or marked to fail', () => {
    for (const name of ['ezd-2080-editor-room.spec.ts', 'ezd-2212-editor-room.spec.ts', 'ezd-2227-editor-room.spec.ts']) {
      const text = spec(name);
      assert.doesNotMatch(text, /test\.(skip|fixme|fail)\b/, name);
      assert.doesNotMatch(text, /test\.describe\.(skip|fixme)\b/, name);
    }
  });

  test('AC-EZD-2227-3 the editor budget stays 500,000 bytes and the spec download budgets keep their values', () => {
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
