// EZD-2080 (AC-EZD-2080-1 "... the measure the gate uses is the same on both, or the difference is written down in
// docs/architecture.md with its cause"): why the Mac trend read the editor about 24 KB under the GitHub runner. The
// cause is a different measure, not a different machine, and this file holds each part of it:
// - the trend line (scripts/loop/perf-trend.mjs editorSize) takes the first `download.editor` row of a perf run;
// - that row is `js-size:editor`, the signed-out dev page /dev/benchmark-plan, counted with its HTML;
// - the real editor, /projects/{project}, is another row that needs the office session, so a run without one (the
//   trend's) cannot read it;
// - the gate's browser tests measure the real editor with measureJsSize and no HTML (app/test-harness/e2e/js-contents.ts),
//   the same code on the Mac and on the runner;
// - docs/architecture.md says so under Page size and loading rules.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { editorSize, EDITOR_BUDGET } from '../../loop/perf-trend.mjs';
import config from '../perf.config.mjs';
import { MEASUREMENTS } from '../registry.mjs';

const repo = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => readFileSync(path.join(repo, rel), 'utf8');
const configRow = (id) => config.measurements.find((m) => m.id === id);

describe('EZD-2080 the two editor download measures', () => {
  test('AC-EZD-2080-1 the trend line reads the first download.editor row, which is the dev page with its HTML', () => {
    assert.equal(EDITOR_BUDGET, 'download.editor');
    const first = MEASUREMENTS.find((m) => m.budget === 'download.editor');
    assert.equal(first.id, 'js-size:editor');
    const dev = configRow('js-size:editor');
    assert.equal(dev.url, '/dev/benchmark-plan');
    assert.equal(dev.document, true);
    assert.equal(dev.session, undefined);
    // A run where the real page's row is an error (no office session) and the dev page's passed: the trend reads
    // the dev page's value (the 2026-12-08 trend run, perf-results/history.jsonl).
    const run = {
      measurements: [
        { id: 'js-size:editor', budgetId: 'download.editor', status: 'pass', value: 475781 },
        { id: 'js-size:editor-project', budgetId: 'download.editor', status: 'error', value: null },
      ],
    };
    assert.equal(editorSize(run), 475781);
  });

  test('AC-EZD-2080-1 the real editor is its own row, signed in with the office session and without its HTML', () => {
    const real = configRow('js-size:editor-project');
    assert.equal(real.url, '/projects/{project}');
    assert.equal(real.budget, 'download.editor');
    assert.equal(real.session, 'office');
    assert.equal(real.document, undefined);
  });

  test('AC-EZD-2080-1 the gate browser tests measure with the perf measureJsSize, JavaScript and CSS only', () => {
    const helper = read('app/test-harness/e2e/js-contents.ts');
    const body = helper.slice(helper.indexOf('export async function signedInJsSize'));
    assert.match(body, /perf\('js-size\.mjs'\)/);
    assert.match(body, /measureJsSize\(\s*wrap\(browser, storageState\),\s*PROFILES\.desktop,\s*BASE_URL,\s*url,\s*\)/);
    assert.doesNotMatch(body, /document:\s*true/);
  });

  test('AC-EZD-2080-1 docs/architecture.md writes the difference down with its cause', () => {
    const doc = read('docs/architecture.md');
    const at = doc.indexOf("**The editor's size on the Mac trend and in the gate (EZD-2080).**");
    assert.notEqual(at, -1);
    const para = doc.slice(at, doc.indexOf('\n', at));
    assert.ok(at > doc.indexOf('### Page size and loading rules (EZD-2000)'));
    for (const part of [
      'different pages, not different machines',
      '`/projects/<id>`',
      'the same on the Mac and on the GitHub runner',
      '`js-size:editor`',
      '`/dev/benchmark-plan`',
      'counts its HTML too',
      '405,490 JavaScript + 8,650 CSS + 61,641 HTML = 475,781',
    ]) {
      assert.ok(para.includes(part), part);
    }
    assert.equal(405490 + 8650 + 61641, 475781);
  });
});
