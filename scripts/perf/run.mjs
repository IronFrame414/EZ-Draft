// EZD-017 Step 8 (vault/plans/EZD-017.md R0, K1-K4): the perf check CLI, run by the gate as `pnpm run perf`.
// node scripts/perf/run.mjs [--base-url <url>] [--config <file>] [--pan-url <path>] [--only <id,id>] [--out <dir>]
//   [--storage-state <file>] [--project <uuid>] [--office-storage-state <file>] [--benchmark-project <uuid>]
//   [--house-project <uuid>]
// EZD-1998: --project fills `{project}` in config URLs, so the field rows measure the real pages of a seeded project;
// --storage-state is a Playwright storage state (a signed-in session) those rows' pages open with. Other rows open
// signed out. EZD-2000: --office-storage-state is the signed-in office session the rows with `session: 'office'` open
// with (Projects, Settings, the editor of the seeded project). EZD-1701: --benchmark-project fills `{benchmark}`, the
// seeded benchmark project the editor rows open with the office session; the trend rows over their budget are listed
// after PERF PASS or PERF FAIL as `PERF TREND OVER BUDGET: <id> <value> > <budget>`. EZD-3157: --house-project fills
// `{house}`, the seeded one-floor house (40 walls, 300 items) the sheet set, PDF export and takeoff rows open.
// Exit 0 pass; 1 any fail or error, or a run error; 2 usage error (no results file).
import path from 'node:path';
import process from 'node:process';
import { UsageError, failLines, runCheck, trendOverLines } from './check.mjs';

const FLAGS = {
  '--base-url': 'baseUrl',
  '--config': 'configPath',
  '--pan-url': 'panUrl',
  '--only': 'only',
  '--out': 'outDir',
  '--storage-state': 'storageState',
  '--project': 'project',
  '--office-storage-state': 'officeStorageState',
  '--benchmark-project': 'benchmarkProject',
  '--house-project': 'houseProject',
};

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const key = FLAGS[argv[i]];
    if (!key) throw new UsageError(`unknown argument ${argv[i]}`);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${argv[i - 1]} needs a value`);
    opts[key] = key === 'only' ? value.split(',').filter((s) => s !== '') : value;
  }
  return opts;
}

async function main() {
  const repoRoot = path.resolve(import.meta.dirname, '..', '..');
  let exitCode;
  let results;
  let report;
  try {
    const opts = parseArgs(process.argv.slice(2));
    ({ exitCode, results, bundleReport: report } = await runCheck({ repoRoot, cwd: process.cwd(), ...opts }));
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`perf: ${e.message}\n`);
      return 2;
    }
    throw e;
  }
  for (const r of results.measurements) {
    process.stdout.write(`${r.id}  ${r.status}  ${r.value}  ${r.budget}\n`);
  }
  // EZD-020 Step 6: the bundle report, after the per-measurement lines and before PERF PASS or PERF FAIL.
  if (report) process.stdout.write(`\n${report}\n`);
  if (results.error) {
    process.stdout.write(`PERF FAIL: ${results.error}\n`);
  } else if (results.pass) {
    process.stdout.write('PERF PASS\n');
  } else {
    const bad = results.measurements.filter((r) => r.status === 'fail' || r.status === 'error');
    process.stdout.write(`PERF FAIL: ${bad.map((r) => r.id).join(', ')}\n`);
  }
  // EZD-2153: each failing row with its value and budget, so the cause is the first thing read.
  for (const line of failLines(results.measurements)) process.stdout.write(`${line}\n`);
  // EZD-1701 (AC-EZD-1701-1): the trend rows marked over budget, for the ticket report.
  for (const line of trendOverLines(results.measurements)) process.stdout.write(`${line}\n`);
  return exitCode;
}

process.exitCode = await main();
