// EZD-2055: the types-check and restore-drill script tests no longer time out at 5 minutes on a busy Mac.
// AC-EZD-2055-1 and AC-EZD-2055-3 are measurements; they are kept in ezd-2055-timings.json (the same numbers as the
// EZD-2055 commit message) and checked here against the criteria. AC-EZD-2055-2 is checked against the code: the
// slow steps are shared, the 300 s limit and every assertion stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const read = (rel) => readFileSync(path.join(repo, rel), 'utf8');
const record = JSON.parse(readFileSync(path.join(here, 'ezd-2055-timings.json'), 'utf8'));
const FILES = ['types-check.test.mjs', 'restore-drill.test.mjs'];
const HALF_LIMIT_S = 150;

test('AC-EZD-2055-1 where the time goes is written per file: each test, the slowest child, alone and in a gate', () => {
  assert.equal(record.limit_s, 300);
  for (const f of FILES) {
    const before = record.before_fix[f];
    assert.ok(before, `${f}: a measurement before the fix`);
    assert.ok(before.file_s > 0, `${f}: file duration`);
    assert.ok(Object.keys(before.tests_s).length >= 4, `${f}: each test's duration`);
    assert.equal(typeof before.slowest_child.command, 'string', `${f}: slowest child command`);
    assert.match(before.other_lane_gate, /lane \d/, `${f}: measured while another lane's gate ran`);
    const after = record.after_fix[f];
    assert.ok(after.alone.file_s > 0, `${f}: the file run alone`);
    assert.match(after.alone.other_lane_gate, /lane \d/, `${f}: alone, another lane's gate running`);
    assert.ok(after.in_gate.suite_s > 0, `${f}: the file inside a full gate run`);
  }
  // The slow step named per file is the one the fix shares.
  assert.match(record.before_fix['types-check.test.mjs'].slowest_child.command, /gen types/);
  assert.match(record.before_fix['restore-drill.test.mjs'].slowest_child.command, /supabase start/);
});

test('AC-EZD-2055-3 both files passed 5 runs in a row while other lanes ran gates, each under half the 300 s limit', () => {
  for (const f of FILES) {
    const runs = record.five_runs.filter((r) => r.file === f);
    assert.deepEqual(runs.map((r) => r.run), [1, 2, 3, 4, 5], `${f}: 5 runs in a row`);
    for (const r of runs) {
      assert.equal(r.exit, 0, `${f} run ${r.run} passed`);
      assert.ok(r.s < HALF_LIMIT_S, `${f} run ${r.run}: ${r.s} s is under ${HALF_LIMIT_S} s`);
      assert.ok(r.other_checks >= 1, `${f} run ${r.run}: another lane's gate was running`);
    }
  }
});

// The assertion messages of restore-drill.test.mjs before EZD-2055 (both drills); each is still asserted.
const DRILL_MESSAGES = [
  '(1) a.bin byte-identical', '(1) b.txt byte-identical', '(1) exit 0', '(2) exactly one new db/<ts>/ prefix',
  '(2) exit 0', '(2) manifest newest_migration', '(2) the prefix holds the three dump files and the manifest',
  '(2) the source has 0 rows for P', '(3) exit 0', '(3) no problems', '(3) ok true', '(3) projects_found',
  'a.bin SHA-256', 'b.txt SHA-256', 'both files download from scratch Storage', 'check exit 0', 'check last line keys',
  'check ok', 'check stale empty', 'db exit 0', 'every child output was captured', 'exactly one new db/<ts>/ prefix',
  'files CLI last line keys', 'files exit 0', 'files_checked', 'files_restored', 'manifest newest_migration',
  'no problems', 'orphan_rows', 'projects_found', 'restore dump', 'restore exit 0', 'restore newest_migration',
  'restore ok', 'scratch auth user', 'scratch max(version)', 'scratch project row', 'scratch tenant row',
  'sent_files_soft_delete is enabled', 'the restore last JSON line was found', 'the source still has 0 rows for P',
  'upload a.bin', 'upload b.txt', '${k} output captured', '${k} output does not contain the ${label}',
];

test('AC-EZD-2055-2 the slow steps are shared, the 300 s limit is not raised and every assertion stays', () => {
  const check = read('scripts/check.mjs');
  assert.ok(check.includes("'--test-timeout=300000'"), 'the scripts tests keep the 300 s test timeout');
  assert.doesNotMatch(check, /--test-timeout=(?!300000')/, 'no other test timeout');

  // Types: the command shares runs; T7 still runs 8 real checks in each of 10 rounds within 300 s.
  assert.match(read('scripts/db/gen-types.mjs'), /runGenTypes\(\{ check, file, share: true \}\)/);
  const types = read('scripts/db/__tests__/types-check.test.mjs');
  assert.ok(types.includes("'EZD-200 T7 eight concurrent real checks pass in ten rounds', { timeout: 300000 }"));
  assert.ok(types.includes('for (let round = 1; round <= 10; round += 1)'), 'ten rounds');
  assert.ok(types.includes('Array.from({ length: 8 }, () => runOne())'), 'eight checks a round');
  assert.ok(types.includes("spawn('node', [genTypesScript, '--check']"), 'the real command');

  // Restore drill: one restore (one scratch stack start) serves both drills, and every old assertion is still there.
  const drill = read('scripts/backup/__tests__/restore-drill.test.mjs');
  assert.equal(drill.split("'scripts/backup/restore.mjs'").length - 1, 1, 'restore.mjs runs once per file');
  for (const m of DRILL_MESSAGES) {
    const quoted = m.includes('${') ? `\`${m}\`` : `'${m}'`;
    assert.ok(drill.includes(quoted), `still asserted: ${m}`);
  }
});
