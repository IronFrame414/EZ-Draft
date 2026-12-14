// EZD-2157 K1, K2.
// AC-EZD-2157-5 (the Projects route stays within its download budget; no budget is raised): K1 holds the budget
// rows the Projects page is measured against to the values decided before this ticket: `download.projects-settings`
// 300 KB of 1,000 bytes (11 Budgets Download size; Q-0071 (a); Q-0586, Josh 2026-11-05), the `/` rows of
// scripts/perf/perf.config.mjs still on that budget and on `contents.office`, and neither file naming this ticket
// (no row added, allowed through or changed for it). That the page is within the budget is measured by the
// browser test of the same id in app/e2e/ezd-2157-projects-server-first-load.spec.ts and by the gate's perf rows.
// AC-EZD-2157-6 (the gate passes): the gate's test step runs the app Vitest project and its e2e stage every spec
// in app/e2e; K2 shows both take this ticket's test files.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(appDir, rel), 'utf8');

const NEW_TESTS = [
  'src/app/(office)/page.first-load.test.tsx',
  'src/lib/projects/projects-store.initial.test.ts',
  'src/server/projects/first-load.db.test.ts',
  'src/server/projects/first-load.kept-checks.test.ts',
];
const NEW_SPEC = 'e2e/ezd-2157-projects-server-first-load.spec.ts';

describe('EZD-2157 no budget raised', () => {
  it('K1 AC-EZD-2157-5 the Projects page is still measured against 300,000 bytes, and no budget row names this ticket', () => {
    const budgets = read('../scripts/perf/budgets.mjs');
    expect(budgets).toContain('export const KB_BYTES = 1000;');
    expect(budgets).toContain(
      "{ id: 'download.projects-settings', kind: 'gate', unit: 'bytes', value: 300 * KB_BYTES,",
    );
    const config = read('../scripts/perf/perf.config.mjs');
    expect(config).toContain(
      "{ id: 'js-size:projects', url: '/', budget: 'download.projects-settings', ...OFFICE }",
    );
    expect(config).toContain(
      "{ id: 'entry-contents:projects', url: '/', budget: 'contents.office', ...OFFICE }",
    );
    expect(config).toContain(
      "{ id: 'inline-messages:projects', url: '/', budget: 'inline-messages.projects-page', ...OFFICE }",
    );
    for (const [name, text] of [
      ['budgets.mjs', budgets],
      ['perf.config.mjs', config],
    ]) {
      expect(text, name).not.toContain('EZD-2157');
    }
    // No first-load allowance was added for the Projects page either.
    expect(read('../eslint-rules/boundaries.mjs')).not.toContain('EZD-2157');
  });

  it("K2 AC-EZD-2157-6 the gate's test step and browser stage take this ticket's test files", () => {
    expect(read('vitest.config.mts')).toContain(
      "include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']",
    );
    for (const file of NEW_TESTS) expect(existsSync(path.join(appDir, file)), file).toBe(true);
    expect(read('playwright.config.ts')).toContain("testDir: path.join(app, 'e2e')");
    expect(existsSync(path.join(appDir, NEW_SPEC)), NEW_SPEC).toBe(true);
  });
});
