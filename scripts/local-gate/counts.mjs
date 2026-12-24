// Test counts from a check log (scripts/check.mjs writes <dir>/check.log), for the local gate record
// (scripts/local-gate.mjs, Josh 2026-12-24: the release tests run on this Mac, not on GitHub Actions).
// The log is split at the check's `===== <step>: <command>` headers; within a step every summary block the three test
// runners print is added up:
//   node:test  `# tests N`, `# pass N`, `# fail N`, `# cancelled N`, `# skipped N`, `# todo N` (TAP reporter) or the
//              same words after `ℹ` (spec reporter)
//   Vitest     `Test Files  N passed | N failed | N skipped (N)` and `Tests  N passed | N failed | N skipped | N todo (N)`
//   Playwright `N passed (time)`, `N failed`, `N flaky`, `N skipped`, `N did not run`, `N interrupted`
// Pure functions, no I/O. Node built-ins only.

const ANSI = /\x1b\[[0-9;]*m/g;
const HEADER = /^===== ([^:]+): /;
// `pnpm -r run` prefixes each package's lines with `<package> <script>: `.
const PFX = String.raw`^(?:[\w@/.-]+ [\w:.-]+:)?\s*`;
const NODE_LINE = new RegExp(`${PFX}(?:#|ℹ)\\s+(tests|pass|fail|cancelled|skipped|todo)\\s+(\\d+)\\s*$`);
const VITEST_FILES = new RegExp(`${PFX}Test Files\\s+(.*)$`);
const VITEST_TESTS = new RegExp(`${PFX}Tests\\s+(\\d.*)$`);
const PW_LINE = new RegExp(`${PFX}(\\d+) (passed|failed|flaky|skipped|did not run|interrupted)(?: \\([^)]*\\))?\\s*$`);
const NODE_KEYS = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'];
const VITEST_KEYS = ['passed', 'failed', 'skipped', 'todo'];
const PW_KEYS = ['passed', 'failed', 'flaky', 'skipped', 'did not run', 'interrupted'];

const blank = () => ({
  node: Object.fromEntries(NODE_KEYS.map((k) => [k, 0])),
  vitest: { files: Object.fromEntries(['passed', 'failed', 'skipped'].map((k) => [k, 0])), tests: Object.fromEntries(VITEST_KEYS.map((k) => [k, 0])) },
  playwright: Object.fromEntries(PW_KEYS.map((k) => [k.replace(/ /g, '_'), 0])),
});

function vitestParts(text, into) {
  for (const m of text.matchAll(/(\d+)\s+(passed|failed|skipped|todo)\b/g)) if (m[2] in into) into[m[2]] += Number(m[1]);
}

/**
 * Counts per check step. `text` is the whole check.log.
 * @returns {Record<string, ReturnType<typeof blank>>} keyed by step name, in log order
 */
export function countsByStep(text) {
  const out = {};
  let cur = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.replace(ANSI, '').replace(/\r$/, '');
    const h = line.match(HEADER);
    if (h) { cur = out[h[1]] ??= blank(); continue; }
    if (!cur) continue;
    let m = line.match(NODE_LINE);
    if (m) { cur.node[m[1]] += Number(m[2]); continue; }
    m = line.match(VITEST_FILES);
    if (m) { vitestParts(m[1].replace(/\(\d+\)\s*$/, ''), cur.vitest.files); continue; }
    m = line.match(VITEST_TESTS);
    if (m) { vitestParts(m[1].replace(/\(\d+\)\s*$/, ''), cur.vitest.tests); continue; }
    m = line.match(PW_LINE);
    if (m) cur.playwright[m[2].replace(/ /g, '_')] += Number(m[1]);
  }
  return out;
}

/** One total over every step: tests that passed, failed, were skipped, and the Playwright flaky count. */
export function totals(by) {
  const t = { passed: 0, failed: 0, skipped: 0, flaky: 0 };
  for (const s of Object.values(by)) {
    t.passed += s.node.pass + s.vitest.tests.passed + s.playwright.passed;
    t.failed += s.node.fail + s.node.cancelled + s.vitest.tests.failed + s.playwright.failed + s.playwright.interrupted;
    t.skipped += s.node.skipped + s.node.todo + s.vitest.tests.skipped + s.vitest.tests.todo + s.playwright.skipped + s.playwright.did_not_run;
    t.flaky += s.playwright.flaky;
  }
  return t;
}

/** Short text lines, one per step that ran tests, then the total. */
export function countLines(by) {
  const lines = [];
  for (const [name, s] of Object.entries(by)) {
    const parts = [];
    if (s.node.tests) parts.push(`node:test ${s.node.pass} passed, ${s.node.fail + s.node.cancelled} failed, ${s.node.skipped + s.node.todo} skipped of ${s.node.tests}`);
    const v = s.vitest.tests;
    if (v.passed + v.failed + v.skipped + v.todo) parts.push(`vitest ${v.passed} passed, ${v.failed} failed, ${v.skipped + v.todo} skipped in ${s.vitest.files.passed + s.vitest.files.failed} files`);
    const p = s.playwright;
    if (p.passed + p.failed + p.flaky + p.skipped + p.did_not_run + p.interrupted) parts.push(`playwright ${p.passed} passed, ${p.failed + p.interrupted} failed, ${p.flaky} flaky, ${p.skipped} skipped, ${p.did_not_run} did not run`);
    if (parts.length) lines.push(`${name}: ${parts.join('; ')}`);
  }
  const t = totals(by);
  lines.push(`total: ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped, ${t.flaky} flaky`);
  return lines;
}
