// EZD-017 Step 7 (vault/plans/EZD-017.md R0-R2, K1-K4, E1, P5): runs every measurement, evaluates it against
// its budget and writes the results file on every run that passed validation. Node built-ins and the root
// devDependency @playwright/test only.
// EZD-235b Build step 13: the worker-job collector branch (runWorkerJob).
// EZD-1995 (AC-EZD-1995-3): the inline-messages collector branch (measureInlineMessages).
// EZD-3157 (AC-EZD-3157-2): the house collector branch (runHouse) and the `{house}` token (--house-project).
// EZD-3156 (AC-EZD-3156-2): the redraw collector branch (runRedraw), on the same `{house}`.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { BUDGETS } from './budgets.mjs';
import { bundleReport, writeBundleReport } from './bundle-report.mjs';
import { measureInlineMessages } from './inline-messages.mjs';
import { measureJsContents } from './js-contents.mjs';
import { measureCssSize, measureDocumentSize, measureJsSize } from './js-size.mjs';
import { editorInput, redrawInput, runEditor, runRedraw } from './editor-run.mjs';
import { houseInput, runHouse } from './house-run.mjs';
import { frameStats, runPan } from './pan-script.mjs';
import { runWorkerJob, workerJobInput } from './worker-job.mjs';
import { laneAppPorts, readLane } from '../db/lane.mjs';
import { PROFILES } from './perf.config.mjs';
import { MEASUREMENTS } from './registry.mjs';
import { trustedGit } from '../../vault/tools/trusted-git.mjs';

/** K4: a bad flag or config; exit 2, no results file. */
export class UsageError extends Error {}

/** K1, E1: a run error with its code; results are still written. */
class RunError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** The port `next start` listens on: 3200 + 10 x lane (EZD-172); an invalid lane is a usage error (K4). */
export function serverPort(env = process.env) {
  try {
    return laneAppPorts(readLane(env)).perf;
  } catch (error) {
    throw new UsageError(error.message);
  }
}
const SERVER_READY_MS = 120000;
const SERVER_POLL_MS = 500;
const SERVER_KILL_MS = 5000;
// K1: the app server renders the dev and sign-in pages signed out, with no Supabase env.
const STRIPPED_ENV = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_API_GATE_SECRET',
  'EZD_TEST_DB_URL',
];

/** EZD-1701: the detail a relative rule compares with: `value <= changed` names `changed`. */
export function relativeTo(rule) {
  const m = /^value <= ([a-z]+)$/.exec(rule ?? '');
  if (!m) throw new Error(`relative rule ${rule} is not "value <= <name>"`);
  return m[1];
}

/**
 * R2: evaluates InputRows against their budgets. `profile` names the device profile the rows were measured
 * with; Phase 0 has `desktop` only (G12).
 */
export function evaluate(rows, budgets = BUDGETS, profile = 'desktop') {
  void profile;
  const frameMax = budgets['frame.max'];
  const out = rows.map((input) => {
    const b = budgets[input.budgetId];
    const value = input.value ?? null;
    const details = input.details ?? {};
    const row = {
      id: input.id,
      status: null,
      value,
      budgetId: input.budgetId,
      budget: b.rule ?? b.value,
      unit: b.unit,
      source: b.source,
      owner: input.owner,
      details,
    };
    if (input.pending) {
      row.status = 'pending';
    } else if (input.error !== undefined) {
      row.status = 'error';
      row.error = input.error;
    } else if (b.kind === 'gate') {
      // EZD-1701: a relative rule (`value <= <name>`) compares with the detail it names (changed, allowed).
      const ok = b.unit === 'relative' ? value <= details[relativeTo(b.rule)] : value <= b.value;
      row.status = ok ? 'pass' : 'fail';
    } else {
      row.status = 'trend';
      if (value === null) row.withinBudget = null;
      else if (input.budgetId === 'frame.desktop' || input.budgetId === 'frame.ipad')
        row.withinBudget = value <= b.value + b.toleranceMs && details.stats.max <= frameMax.value;
      else row.withinBudget = b.value === null ? null : value <= b.value;
    }
    return row;
  });
  const pass = !out.some((r) => r.status === 'fail' || r.status === 'error');
  return { rows: out, pass };
}

/** EZD-1701 (AC-EZD-1701-1): one line per trend row marked over its budget. */
export function trendOverLines(rows) {
  return rows
    .filter((r) => r.status === 'trend' && r.withinBudget === false)
    .map((r) => `PERF TREND OVER BUDGET: ${r.id} ${r.value} > ${r.budget} ${r.unit}`);
}

/**
 * EZD-2153: one line per row that fails the check (a gate row past its budget, or a row that could not be measured),
 * with its value and budget, so a red check names its cause and is not read as a slow machine.
 */
export function failLines(rows) {
  return rows
    .filter((r) => r.status === 'fail' || r.status === 'error')
    .map((r) => {
      if (r.status === 'error') return `PERF ROW ERROR: ${r.id} ${r.error}`;
      if (typeof r.value === 'number' && typeof r.budget === 'number')
        return `PERF OVER BUDGET: ${r.id} ${r.value} > ${r.budget} ${r.unit} (${r.value - r.budget} over)`;
      return `PERF OVER BUDGET: ${r.id} ${r.value} breaks ${r.budget}`;
    });
}

async function loadConfig(abs) {
  let mod;
  try {
    mod = await import(pathToFileURL(abs).href);
  } catch (e) {
    throw new UsageError(`config ${abs} could not be loaded: ${e.message}`);
  }
  const cfg = mod.default;
  if (!cfg || !Array.isArray(cfg.measurements)) {
    throw new UsageError(`config ${abs} has no measurements array in its default export`);
  }
  return cfg;
}

// EZD-1998: a config URL may name the seeded project as `{project}` (the real field pages need one).
export const PROJECT_TOKEN = '{project}';
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** EZD-1998: the URL with `{project}` filled, or null when it needs a project and none was given. */
// EZD-2218: a row fillBenchmark already left null (no --benchmark-project) stays null, so it is reported as an error
// row and the results are still written; before, `null.includes` threw and the run wrote nothing.
export function fillUrl(url, project) {
  if (typeof url !== 'string' || !url.includes(PROJECT_TOKEN)) return url;
  return project ? url.split(PROJECT_TOKEN).join(project) : null;
}

// EZD-1701: a config URL may name the seeded benchmark project as `{benchmark}` (the editor rows; --benchmark-project).
export const BENCHMARK_TOKEN = '{benchmark}';

/** EZD-1701: the URL with `{benchmark}` filled, or null when it needs the benchmark project and none was given. */
export function fillBenchmark(url, benchmark) {
  if (typeof url !== 'string' || !url.includes(BENCHMARK_TOKEN)) return url;
  return benchmark ? url.split(BENCHMARK_TOKEN).join(benchmark) : null;
}

// EZD-3157: a config URL may name the seeded one-floor house (EZD-3002) as `{house}` (--house-project).
export const HOUSE_TOKEN = '{house}';

/** EZD-3157: the URL with `{house}` filled, or null when it needs the house project and none was given. */
export function fillHouse(url, house) {
  if (typeof url !== 'string' || !url.includes(HOUSE_TOKEN)) return url;
  return house ? url.split(HOUSE_TOKEN).join(house) : null;
}

/** EZD-2000: the sessions a config row may name; a `{project}` row with none opens with the field session. */
export const SESSIONS = ['office'];

/** EZD-2000: the storage state a signed-in row opens with: the office session for `session: 'office'`. */
function stateOf(r, states) {
  if (!r.signedIn) return undefined;
  return r.session === 'office' ? states.office : states.field;
}

/** R1: the registry plus the config's measurements, then --only. */
function planRows(cfg, only) {
  const rows = MEASUREMENTS.map((m) => ({ ...m, url: undefined }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const entry of cfg.measurements) {
    // EZD-2000: `session: 'office'` opens the row's page with the office session (--office-storage-state).
    if (entry.session !== undefined && !SESSIONS.includes(entry.session)) {
      throw new UsageError(`config entry ${entry.id}: session ${entry.session} is not one of ${SESSIONS.join(', ')}`);
    }
    // EZD-2000: an `allow` list names packages a contents row lets through, each with its reason written.
    if (entry.allow !== undefined) {
      const ok =
        entry.id.startsWith('entry-contents:') &&
        Array.isArray(entry.allow) &&
        entry.allow.every(
          (a) => typeof a?.key === 'string' && typeof a?.reason === 'string' && a.reason.trim().length > 0,
        );
      if (!ok) {
        throw new UsageError(`config entry ${entry.id}: allow must be on an entry-contents row, each { key, reason }`);
      }
    }
    if (entry.budget !== undefined && !Object.hasOwn(BUDGETS, entry.budget)) {
      throw new UsageError(`config entry ${entry.id}: budget ${entry.budget} is not in BUDGETS`);
    }
    const known = byId.get(entry.id);
    if (known) {
      known.url = entry.url;
      // EZD-1995: a size row may count the page's HTML document too.
      if (entry.document === true) known.document = true;
      if (entry.session !== undefined) known.session = entry.session;
      if (entry.allow !== undefined) known.allow = entry.allow;
      continue;
    }
    if (entry.budget === undefined) {
      throw new UsageError(`config entry ${entry.id} is not in the registry and has no budget`);
    }
    const row = {
      id: entry.id,
      budget: entry.budget,
      status: 'active',
      owner: 'config',
      // EZD-020 Step 5: entry-contents rows go to js-contents.mjs; EZD-1996: css-size rows measure CSS alone;
      // EZD-1995: inline-messages rows measure the messages in the page's HTML; any other config-only row is a size
      // row.
      collector: entry.id.startsWith('entry-contents:')
        ? 'js-contents'
        : entry.id.startsWith('css-size:')
          ? 'css-size'
          : entry.id.startsWith('inline-messages:')
            ? 'inline-messages'
            : entry.id.startsWith('document-size:')
              ? 'document-size'
              : 'js-size',
      url: entry.url,
      ...(entry.document === true ? { document: true } : {}),
      ...(entry.session !== undefined ? { session: entry.session } : {}),
      ...(entry.allow !== undefined ? { allow: entry.allow } : {}),
    };
    rows.push(row);
    byId.set(row.id, row);
  }
  if (!only) return rows;
  if (only.length === 0) throw new UsageError('--only: no measurement ids');
  for (const id of only) {
    if (!byId.has(id)) throw new UsageError(`--only: unknown measurement ${id}`);
  }
  return rows.filter((r) => only.includes(r.id));
}

function contextOptions(profile) {
  return {
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
    hasTouch: profile.hasTouch,
    isMobile: profile.isMobile,
  };
}

/** P5, H1, P3, P4: the InputRow fields of one pan row from the pan's outcome. */
function panInput(id, pan, name) {
  if (pan.unexpected) return { error: 'unexpected_error', details: { profile: name } };
  if (pan.error !== undefined) {
    return {
      error: pan.error,
      details: { status: pan.status, reactDetected: pan.reactDetected, profile: name },
    };
  }
  switch (id.split(':')[0]) {
    case 'react-commits-during-pan': {
      const details = {
        reactDetected: pan.reactDetected,
        renderers: pan.renderers,
        pointerMoves: pan.pointerMoves,
        wheelSteps: pan.wheelSteps,
        profile: name,
      };
      return pan.reactDetected
        ? { value: pan.commits, details }
        : { error: 'react_not_detected', details };
    }
    // EZD-356: each pan long task and the load average, so a red run shows when it happened and under what load.
    case 'long-tasks-during-pan':
      return {
        value: pan.longTasksPan,
        details: { profile: name, tasks: pan.panTasks, waits: pan.panWaits, load1: pan.load1, misses: pan.panMisses },
      };
    case 'long-tasks-during-load':
      return { value: pan.longTasksLoad, details: { profile: name } };
    case 'frame-times-during-pan': {
      const stats = frameStats(pan.intervals);
      const p = PROFILES[name];
      return {
        value: stats.p95,
        details: {
          stats,
          profile: name,
          viewport: p.viewport,
          deviceScaleFactor: p.deviceScaleFactor,
          cpuThrottleRate: p.cpuThrottleRate,
          durationMs: pan.durationMs,
        },
      };
    }
    default:
      throw new Error(`no pan value for ${id}`);
  }
}

const logStack = (e) => process.stderr.write(`${e?.stack ?? e}\n`);

// EZD-901b: a pan row runs on its config URL when it has one, else on the run's pan URL; one pan per profile and URL.
const panKey = (r, panUrl) => `${r.profile} ${r.url ?? panUrl}`;

async function collect(browser, profile, baseUrl, panUrl, plan, states) {
  const pans = new Map();
  const panRuns = new Map();
  for (const r of plan) {
    if (r.status === 'active' && r.collector === 'pan') {
      panRuns.set(panKey(r, panUrl), { name: r.profile, url: r.url ?? panUrl });
    }
  }
  for (const [key, { name, url }] of panRuns) {
    const pp = PROFILES[name];
    if (!pp) throw new Error(`no profile ${name}`);
    const context = await browser.newContext(contextOptions(pp));
    try {
      pans.set(key, await runPan(context, baseUrl, url, pp));
    } catch (e) {
      logStack(e);
      pans.set(key, { unexpected: true });
    } finally {
      await context.close();
    }
  }
  // EZD-1701: one editor run per profile and URL, in its own context with the office session.
  const editors = new Map();
  for (const r of plan) {
    if (r.status !== 'active' || r.collector !== 'editor' || !r.url || states.office === undefined) continue;
    const key = `${r.profile} ${r.url}`;
    if (editors.has(key)) continue;
    const pp = PROFILES[r.profile];
    if (!pp) throw new Error(`no profile ${r.profile}`);
    const context = await browser.newContext({ ...contextOptions(pp), storageState: states.office });
    try {
      editors.set(key, await runEditor(context, baseUrl, r.url, pp));
    } catch (e) {
      logStack(e);
      editors.set(key, { unexpected: true });
    } finally {
      await context.close();
    }
  }
  // EZD-3157: one house run per profile and URL, in its own context with the office session.
  const houses = new Map();
  for (const r of plan) {
    if (r.status !== 'active' || r.collector !== 'house' || !r.url || states.office === undefined) continue;
    const key = `${r.profile} ${r.url}`;
    if (houses.has(key)) continue;
    const pp = PROFILES[r.profile];
    if (!pp) throw new Error(`no profile ${r.profile}`);
    const context = await browser.newContext({ ...contextOptions(pp), storageState: states.office });
    try {
      houses.set(key, await runHouse(context, baseUrl, r.url, pp));
    } catch (e) {
      logStack(e);
      houses.set(key, { unexpected: true });
    } finally {
      await context.close();
    }
  }
  // EZD-3156: one redraw run per profile and URL, in its own context with the office session.
  const redraws = new Map();
  for (const r of plan) {
    if (r.status !== 'active' || r.collector !== 'redraw' || !r.url || states.office === undefined) continue;
    const key = `${r.profile} ${r.url}`;
    if (redraws.has(key)) continue;
    const pp = PROFILES[r.profile];
    if (!pp) throw new Error(`no profile ${r.profile}`);
    const context = await browser.newContext({ ...contextOptions(pp), storageState: states.office });
    try {
      redraws.set(key, await runRedraw(context, baseUrl, r.url, pp));
    } catch (e) {
      logStack(e);
      redraws.set(key, { unexpected: true });
    } finally {
      await context.close();
    }
  }
  const inputs = [];
  for (const r of plan) {
    const base = { id: r.id, budgetId: r.budget, owner: r.owner };
    if (r.status === 'pending') {
      inputs.push({ ...base, pending: true });
    } else if (r.collector === 'pan') {
      inputs.push({ ...base, ...panInput(r.id, pans.get(panKey(r, panUrl)), r.profile) });
    } else if (r.url === null) {
      // EZD-1998: the row measures a seeded project's page and the run was given no --project.
      inputs.push({ ...base, error: 'no_project' });
    } else if (r.session === 'office' && states.office === undefined) {
      // EZD-2000: the row measures a signed-in office page and the run was given no --office-storage-state.
      inputs.push({ ...base, error: 'no_office_session' });
    } else if (r.collector === 'editor') {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      const got = editorInput(r.id, editors.get(`${r.profile} ${r.url}`), r.profile);
      inputs.push({ ...base, ...got, details: { ...got.details, url: r.url } });
    } else if (r.collector === 'house') {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      const got = houseInput(r.id, houses.get(`${r.profile} ${r.url}`), r.profile);
      inputs.push({ ...base, ...got, details: { ...got.details, url: r.url } });
    } else if (r.collector === 'redraw') {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      const got = redrawInput(r.id, redraws.get(`${r.profile} ${r.url}`), r.profile);
      inputs.push({ ...base, ...got, details: { ...got.details, url: r.url } });
    } else if (
      r.collector === 'js-size' ||
      r.collector === 'css-size' ||
      r.collector === 'inline-messages' ||
      r.collector === 'document-size'
    ) {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      const measure =
        r.collector === 'css-size'
          ? measureCssSize
          : r.collector === 'inline-messages'
            ? measureInlineMessages
            : r.collector === 'document-size'
              ? measureDocumentSize
              : measureJsSize;
      try {
        const opts = { storageState: stateOf(r, states), document: r.document === true };
        inputs.push({ ...base, ...(await measure(browser, profile, baseUrl, r.url, opts)) });
      } catch (e) {
        logStack(e);
        inputs.push({ ...base, error: 'unexpected_error' });
      }
    } else if (r.collector === 'js-contents') {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      try {
        const entry = r.budget.slice('contents.'.length);
        const ctx = { browser, profile, baseUrl, storageState: stateOf(r, states) };
        inputs.push({ ...base, ...(await measureJsContents(ctx, r.url, entry, r.allow)) });
      } catch (e) {
        logStack(e);
        inputs.push({ ...base, error: 'unexpected_error' });
      }
    } else if (r.collector === 'worker-job') {
      if (!r.url) {
        inputs.push({ ...base, error: 'no_url' });
        continue;
      }
      const pp = PROFILES[r.profile];
      if (!pp) throw new Error(`no profile ${r.profile}`);
      const context = await browser.newContext(contextOptions(pp));
      try {
        inputs.push({ ...base, ...workerJobInput(await runWorkerJob(context, baseUrl, r.url, pp), r.profile) });
      } catch (e) {
        logStack(e);
        inputs.push({ ...base, error: 'unexpected_error', details: { profile: r.profile } });
      } finally {
        await context.close();
      }
    } else {
      throw new Error(`active measurement ${r.id} has no collector`);
    }
  }
  return inputs;
}

async function readWebglRenderer(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl');
        if (!gl) return null;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? null;
      } catch {
        return null;
      }
    });
  } finally {
    await page.close();
  }
}

function gitCommit(repoRoot) {
  const r = trustedGit(repoRoot, ['rev-parse', 'HEAD']);
  return r.status === 0 ? r.stdout.trim() || null : null;
}

function machineInfo() {
  const cpus = os.cpus();
  return {
    platform: os.platform(),
    cpuModel: cpus[0]?.model ?? null,
    cpuCount: cpus.length,
    totalMemGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    node: process.version,
    ci: process.env.CI !== undefined,
  };
}

/** K1: `next start` on 127.0.0.1:3200 from the existing build, ready when /dev/shell answers 200. */
export async function startAppServer(repoRoot) {
  const appDir = path.join(repoRoot, 'app');
  if (!existsSync(path.join(appDir, '.next', 'BUILD_ID'))) {
    process.stderr.write('run pnpm build first\n');
    throw new RunError('no_build');
  }
  const env = { ...process.env };
  for (const k of STRIPPED_ENV) delete env[k];
  const child = spawn(
    process.execPath,
    [
      path.join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next'),
      'start',
      '-p',
      String(serverPort()),
      '-H',
      '127.0.0.1',
    ],
    { cwd: appDir, env, stdio: 'ignore' },
  );
  let exited = false;
  const exitedPromise = new Promise((resolve) => {
    child.once('exit', () => {
      exited = true;
      resolve();
    });
    child.once('error', () => {
      exited = true;
      resolve();
    });
  });
  const stop = async () => {
    if (exited) return;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), SERVER_KILL_MS);
    await exitedPromise;
    clearTimeout(timer);
  };
  const baseUrl = `http://127.0.0.1:${serverPort()}`;
  const deadline = Date.now() + SERVER_READY_MS;
  while (!exited && Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/dev/shell`);
      await r.body?.cancel();
      if (r.status === 200) return { baseUrl, stop };
    } catch {
      // not listening yet
    }
    await sleep(SERVER_POLL_MS);
  }
  await stop();
  throw new RunError('server_not_ready');
}

/** K3: latest.json overwritten, the same object appended as one line to history.jsonl. */
export function writeResults(outDir, results) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(results, null, 2) + '\n');
  appendFileSync(path.join(outDir, 'history.jsonl'), JSON.stringify(results) + '\n');
}

/**
 * Validates the config (UsageError, K4), then measures, evaluates and writes the results (K3).
 * @returns {Promise<{ exitCode: 0 | 1; results: object; bundleReport: string | null }>}
 */
export async function runCheck(options) {
  const { repoRoot, cwd } = options;
  serverPort(); // a bad EZD_LANE is a usage error before anything runs (K4)
  const configPath = options.configPath
    ? path.resolve(cwd, options.configPath)
    : path.join(repoRoot, 'scripts', 'perf', 'perf.config.mjs');
  const cfg = await loadConfig(configPath);
  const plan = planRows(cfg, options.only);
  // EZD-1998: the seeded project and the signed-in session for the real field pages.
  if (options.project !== undefined && !PROJECT_ID.test(options.project)) {
    throw new UsageError(`--project ${options.project} is not a project id`);
  }
  // EZD-1701: the seeded benchmark project the editor rows open.
  if (options.benchmarkProject !== undefined && !PROJECT_ID.test(options.benchmarkProject)) {
    throw new UsageError(`--benchmark-project ${options.benchmarkProject} is not a project id`);
  }
  // EZD-3157: the seeded one-floor house the house rows open.
  if (options.houseProject !== undefined && !PROJECT_ID.test(options.houseProject)) {
    throw new UsageError(`--house-project ${options.houseProject} is not a project id`);
  }
  for (const r of plan) {
    // Only the project's pages and (EZD-2000) office-session rows open signed in; the other pages (sign-in among them)
    // are measured signed out.
    r.signedIn = (typeof r.url === 'string' && r.url.includes(PROJECT_TOKEN)) || r.session === 'office';
    r.url = fillUrl(fillHouse(fillBenchmark(r.url, options.benchmarkProject), options.houseProject), options.project);
  }
  let storageState;
  if (options.storageState !== undefined) {
    storageState = path.resolve(cwd, options.storageState);
    if (!existsSync(storageState)) throw new UsageError(`--storage-state ${storageState} does not exist`);
  }
  // EZD-2000: the signed-in office session (an all-rights member of the seeded project's company).
  let officeStorageState;
  if (options.officeStorageState !== undefined) {
    officeStorageState = path.resolve(cwd, options.officeStorageState);
    if (!existsSync(officeStorageState)) {
      throw new UsageError(`--office-storage-state ${officeStorageState} does not exist`);
    }
  }
  const panUrl = options.panUrl ?? cfg.panUrl;
  const outDir = options.outDir ? path.resolve(cwd, options.outDir) : path.join(cwd, 'perf-results');
  const profile = PROFILES[cfg.profile];
  const base = path.basename(cwd);

  const results = {
    schema: 1,
    runAt: new Date().toISOString(),
    ticket: /^EZD-\d{3,4}[a-z]?$/.test(base) ? base : null,
    commit: gitCommit(repoRoot),
    config: configPath,
    profile: cfg.profile,
    viewport: profile?.viewport ?? null,
    machine: machineInfo(),
    browser: null,
    measurements: [],
    pass: false,
  };

  let server = null;
  let browser = null;
  try {
    let baseUrl = options.baseUrl;
    if (baseUrl) {
      try {
        const r = await fetch(`${baseUrl}/`);
        await r.body?.cancel();
      } catch {
        throw new RunError('base_url_unreachable');
      }
    } else {
      server = await startAppServer(repoRoot);
      baseUrl = server.baseUrl;
    }
    browser = await chromium.launch({ headless: true });
    results.browser = { name: 'chromium', version: browser.version(), webglRenderer: null };
    results.browser.webglRenderer = await readWebglRenderer(browser);
    const inputs = await collect(browser, profile, baseUrl, panUrl, plan, { field: storageState, office: officeStorageState });
    const { rows, pass } = evaluate(inputs, BUDGETS, cfg.profile);
    results.measurements = rows;
    results.pass = pass;
  } catch (e) {
    if (!(e instanceof RunError)) logStack(e);
    results.error = e instanceof RunError ? e.code : 'unexpected_error';
    results.measurements = [];
    results.pass = false;
  } finally {
    if (browser) await browser.close().catch(logStack);
    if (server) await server.stop();
  }

  writeResults(outDir, results);
  // EZD-020 Step 6: the bundle report, whenever at least one entry-contents row was measured.
  const report = bundleReport(results);
  if (report !== null) writeBundleReport(outDir, report);
  return { exitCode: results.pass ? 0 : 1, results, bundleReport: report };
}
