// EZD-2089 (AC-EZD-2089-1): the shared wait for the editor to be ready gives it the 30 s EZD-2079 settled on, and no
// file under app/e2e waits for `data-editor-state` "ready" any other way.
// AC-EZD-2089-4 (the gate passes): the gate's test step runs this file, and its e2e step runs the specs that wait
// through the helper.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { testId: string; attribute: string; value: string; timeout: number | undefined }[] =
  [];

// The harness's `expect` is Playwright's; here it records what the helper asks of the page.
vi.mock('./test', () => ({
  expect: (locator: { testId: string }) => ({
    toHaveAttribute: async (attribute: string, value: string, options?: { timeout?: number }) => {
      calls.push({ testId: locator.testId, attribute, value, timeout: options?.timeout });
    },
  }),
}));

const page = { getByTestId: (testId: string) => ({ testId }) } as never;

// A wait for "ready" written out in a spec: the attribute and the value as two arguments, or as a CSS selector.
const BARE_READY_WAIT =
  /data-editor-state['"`]\s*,\s*['"`]ready|data-editor-state\s*=\s*\\?['"]?ready/;

const e2eDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../e2e');

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('EZD-2089 the shared wait for the editor to be ready', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('waits for data-editor-state "ready" on the editor-state element with the 30 s limit', async () => {
    const { EDITOR_READY_TIMEOUT_MS, expectEditorReady } = await import('./editor-ready');
    expect(EDITOR_READY_TIMEOUT_MS).toBe(30_000);
    await expectEditorReady(page);
    expect(calls).toEqual([
      { testId: 'editor-state', attribute: 'data-editor-state', value: 'ready', timeout: 30_000 },
    ]);
  });

  it('takes a longer limit (the benchmark project) and never one under 30 s', async () => {
    const { expectEditorReady } = await import('./editor-ready');
    await expectEditorReady(page, { timeout: 60_000 });
    await expectEditorReady(page, { timeout: 5_000 });
    await expectEditorReady(page, { timeout: undefined });
    expect(calls.map((c) => c.timeout)).toEqual([60_000, 30_000, 30_000]);
  });

  it('the static check knows a bare wait when it sees one', () => {
    const bare = [
      "await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready');",
      "await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', { timeout: 30_000 });",
      'await expect(editorState(page)).toHaveAttribute("data-editor-state", "ready");',
      "await expect(editorState(page)).toHaveAttribute(\n  'data-editor-state',\n  'ready',\n);",
      `await expect(p.locator('[data-testid="editor-state"][data-editor-state="ready"]')).toHaveCount(1);`,
      "await page.waitForSelector('[data-editor-state=ready]');",
    ];
    for (const line of bare) expect(BARE_READY_WAIT.test(line), line).toBe(true);
    const fine = [
      'await expectEditorReady(page);',
      "await expect(editorState(page)).toHaveAttribute('data-editor-state', 'loading');",
      "await expect(editorState(page)).not.toHaveAttribute('data-editor-state', 'loading');",
      "stateAfterHold = await tid(page, 'editor-state').getAttribute('data-editor-state');",
    ];
    for (const line of fine) expect(BARE_READY_WAIT.test(line), line).toBe(false);
  });

  it('no file under app/e2e waits for data-editor-state "ready" without the helper', () => {
    const files = tsFiles(e2eDir);
    // The folder is the real one: the specs the audit named are in it.
    expect(files.map((f) => path.relative(e2eDir, f))).toEqual(
      expect.arrayContaining([
        'status-bar.spec.ts',
        'plan-text-failed.spec.ts',
        'send-set.spec.ts',
      ]),
    );
    const bare = files.flatMap((file) => {
      const lines = readFileSync(file, 'utf8').split('\n');
      return lines.flatMap((line, i) => {
        // A call broken over lines by the formatter: the attribute on one line, the value on the next.
        const text = `${line}\n${lines[i + 1] ?? ''}`;
        return line.includes('data-editor-state') && BARE_READY_WAIT.test(text)
          ? [`${path.relative(e2eDir, file)}:${i + 1}`]
          : [];
      });
    });
    expect(bare).toEqual([]);
  });

  it('the specs the audit named wait through the helper', () => {
    for (const name of [
      'status-bar.spec.ts',
      'plan-text-failed.spec.ts',
      'run-inspector.spec.ts',
      'bearing-wall.spec.ts',
      'project-offline.spec.ts',
      'assistant-panel.spec.ts',
      'cabinet-run.spec.ts',
      'send-composer.spec.ts',
      'send-set.spec.ts',
      'scope-tick-boxes.spec.ts',
    ]) {
      const source = readFileSync(path.join(e2eDir, name), 'utf8');
      expect(source, name).toContain(
        "import { expectEditorReady } from '../test-harness/e2e/editor-ready';",
      );
      expect(source, name).toMatch(/await expectEditorReady\(/);
    }
  });
  // AC-EZD-2089-2: in send-set.spec.ts the Sheets inspector wait comes after the ready wait, which is the shared
  // helper's (the failures at lines 59 and 79 were in tests that open through `sendFromSheets`); send-composer.spec.ts
  // the same. The rest of AC-EZD-2089-2 (no other assertion changed) is a matter of the commit's diff and its message.
  it('AC-EZD-2089-2 the Sheets inspector waits of the send specs follow the shared ready wait', () => {
    const sendSet = readFileSync(path.join(e2eDir, 'send-set.spec.ts'), 'utf8');
    const open = sendSet.slice(sendSet.indexOf('async function sendFromSheets('));
    const body = open.slice(0, open.indexOf('\n}\n'));
    const ready = body.indexOf('await expectEditorReady(page);');
    const sheetsTab = body.indexOf("await tab(page, 'Sheets').click();");
    const inspector = body.indexOf("await expect(id(page, 'sheets-inspector')).toBeVisible();");
    expect(ready).toBeGreaterThan(-1);
    expect(sheetsTab).toBeGreaterThan(ready);
    expect(inspector).toBeGreaterThan(sheetsTab);
    // Every Sheets inspector wait of the file is the one in `sendFromSheets`.
    expect(sendSet.split("'sheets-inspector'").length - 1).toBe(1);
    // The two tests the audit named open through it.
    for (const title of [
      'EZD-719 AC-1 @smoke a client send before permit is labeled Version 1',
      'EZD-719 after Rev 0 a client send is the next Rev, Rev 1',
    ]) {
      const test = sendSet.slice(sendSet.indexOf(`test('${title}'`));
      expect(test.slice(0, test.indexOf('\n  });')), title).toContain(
        'await sendFromSheets(page, ids.P1);',
      );
    }

    const composer = readFileSync(path.join(e2eDir, 'send-composer.spec.ts'), 'utf8');
    const at = composer.indexOf("'sheets-inspector'");
    expect(at).toBeGreaterThan(-1);
    expect(composer.lastIndexOf('await expectEditorReady(page);', at)).toBeGreaterThan(-1);
    expect(composer.split("'sheets-inspector'").length - 1).toBe(1);
  });

  // AC-EZD-2089-3: the comparison from the kept CI traces of status-bar B6 @surface is written in the ticket's
  // assumptions file: the five failing runs, the earlier runs, and the answer on a real slowdown.
  it('AC-EZD-2089-3 the time to ready of status-bar B6 from the kept CI traces is written in the ticket file', () => {
    const file = path.resolve(e2eDir, '../../vault/build/assumptions/EZD-2089.md');
    const rows = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('| EZD-2089 |'));
    const compared = rows.find((row) =>
      row.includes('AC-EZD-2089-3: status-bar B6 @surface, time to ready'),
    );
    expect(compared).toBeDefined();
    for (const run of ['48328287920', '48339050626', '48625747951', '48766413482', '48815412264']) {
      expect(compared, run).toContain(run);
    }
    expect(compared).toContain('Earlier runs:');
    expect(compared).toContain('12-02 to 12-09');
    const slowdown = rows.find((row) =>
      row.includes('AC-EZD-2089-3: is it a real slowdown of the editor load on 12-09'),
    );
    expect(slowdown).toBeDefined();
    expect(rows.some((row) => row.includes('Finding for its own ticket'))).toBe(true);
  });
});
