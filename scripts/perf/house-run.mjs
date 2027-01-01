// EZD-3157 (AC-EZD-3157-2, AC-EZD-3157-3; 2.5D build spec "Performance targets for one floor of a house (about 40
// walls and 300 items)"; vault/build/assumptions/EZD-3157.md): the house collector. It opens the seeded one-floor house
// (EZD-3002 generateHouseFloorModel: 40 walls and 300 items, app/e2e/perf-house-project.ts) in the real editor with the
// office session, and measures in one browser context:
//   pdf-export  the pdf_export job (kind `export`, server/jobs/handlers/pdf-export.ts) of the permit set as one file,
//               queued through the Export route as the menu does and run by the local stack's job runner: the job's
//               created_at (queued) to its finished_at (set once the file is written to storage), both database times.
//               The file is then downloaded and read (pdf-facts.mjs): its pages, against the sheets the job lists, and
//               the pages that draw vector text.
//   sheets      the Sheets tab clicked until every sheet of the set is drawn: the screen draws only the open sheet, so
//               each sheet in the strip is opened in turn, and one counts as drawn when its page is on screen with the
//               renderer's drawing in it, or, when no render was asked for it, QUIET_FRAMES frames after its page shows
//   takeoff     on the Takeoff tab with its lines shown, one edit (one recessed light removed) until its lines show the
//               recomputed numbers, plus the frame that puts them on screen
// Times are trend rows (budgets.mjs). Node built-ins and the page only.
import { applyCpuThrottle, PLAN_READY_SELECTOR } from './pan-script.mjs';
import { EDITOR_READY, openEditor, projectOf, watchSelectors } from './editor-run.mjs';
import { pdfFacts } from './pdf-facts.mjs';

const STEP_MS = 60000;
const JOB_MS = 180000;
const POLL_MS = 100;
/** Frames a sheet's page is shown with no render asked before it counts as drawn (a sheet with no drawing). */
export const QUIET_FRAMES = 3;
/** How long the takeoff lines stay the same before the edit, so a run still going from the open is not timed. */
const STEADY_MS = 1000;
/** The kind of device the takeoff edit removes one of. */
export const TAKEOFF_EDIT = 'remove one recessed_light';

// In the page: queues the permit set's export as one file (the Export menu's request, Q-0209 tick sent).
async function queueExport(projectId) {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/exports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ set: 'permit', split: 'set', acknowledged: true }),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, jobId: body?.jobId ?? null };
}

// In the page: the job as GET /api/jobs/[id] answers it.
async function readJob(jobId) {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
  if (res.status !== 200) return { status: res.status };
  return (await res.json()).job;
}

// In the page: the signed links of a finished export job's files.
async function readFiles({ projectId, jobId }) {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/exports?job=${encodeURIComponent(jobId)}`,
    { cache: 'no-store' },
  );
  if (res.status !== 200) return null;
  return (await res.json()).files ?? null;
}

/** The export job's time, from queued to file written (database times), in ms; null when either is missing. */
export function jobMs(job) {
  const from = Date.parse(job?.createdAt ?? '');
  const to = Date.parse(job?.finishedAt ?? '');
  return Number.isFinite(from) && Number.isFinite(to) ? to - from : null;
}

async function exportPdf(context, page, projectId) {
  const queued = await page.evaluate(queueExport, projectId);
  if (queued.status !== 202 || queued.jobId === null) throw new Error(`export answered ${queued.status}`);
  const deadline = Date.now() + JOB_MS;
  let job;
  for (;;) {
    job = await page.evaluate(readJob, queued.jobId);
    if (job.status === 'done' || job.status === 'failed') break;
    if (Date.now() > deadline) throw new Error(`export job still ${job.status}`);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  if (job.status !== 'done') throw new Error(`export job ${job.status} ${job.error ?? ''}`.trim());
  const listed = job.result?.files ?? [];
  const files = await page.evaluate(readFiles, { projectId, jobId: queued.jobId });
  if (files === null || files.length === 0) throw new Error('export files not listed');
  const res = await context.request.get(files[0].url);
  if (res.status() !== 200) throw new Error(`export file answered ${res.status()}`);
  const bytes = await res.body();
  return {
    ms: jobMs(job),
    jobId: queued.jobId,
    kind: job.kind,
    files: listed.length,
    sheets: listed[0]?.sheets ?? [],
    bytes: bytes.length,
    ...pdfFacts(bytes),
  };
}

// In the page: the Sheets tab clicked, then each sheet of the strip opened in turn until it is drawn.
function regenerateSheets({ quiet, limitMs }) {
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const button = [...document.querySelectorAll('nav[aria-label="Views"] button')].find(
    (b) => b.textContent?.trim() === 'Sheets',
  );
  if (!button) return Promise.resolve({ error: 'no_sheets_tab' });
  const renders = () =>
    Number(document.querySelector('[data-testid="sheets-canvas"]')?.getAttribute('data-sheet-renders') ?? 0);
  const thumbs = () =>
    [...document.querySelectorAll('[data-testid="sheets-strip"] [data-testid^="sheet-thumb-"]')].map((b) =>
      b.getAttribute('data-testid').slice('sheet-thumb-'.length),
    );
  const t0 = performance.now();
  const late = () => performance.now() - t0 > limitMs;
  // Drawn: the renderer's drawing is in the sheet's page when a render was asked since it opened; else the page has
  // shown `quiet` frames with none asked.
  const settle = async (n, r0) => {
    let still = 0;
    for (;;) {
      if (late()) return null;
      const preview = [...document.querySelectorAll('[data-testid="sheet-preview"]')].find(
        (p) => p.getAttribute('data-sheet') === n,
      );
      if (preview) {
        if (renders() > r0) {
          if (preview.querySelector('[data-testid="sheet-drawing"]')) return 'drawing';
          still = 0;
        } else if (++still >= quiet) return 'page';
      }
      await frame();
    }
  };
  return (async () => {
    button.click();
    let numbers = [];
    while (numbers.length === 0) {
      if (late()) return { error: 'no_sheets' };
      await frame();
      numbers = thumbs();
    }
    const drawn = [];
    for (const [i, n] of numbers.entries()) {
      const r0 = i === 0 ? 0 : renders();
      if (i > 0) document.querySelector(`[data-testid="sheet-thumb-${CSS.escape(n)}"]`)?.click();
      const how = await settle(n, r0);
      if (how === null) return { error: 'sheet_not_drawn', sheet: n, drawn };
      drawn.push([n, how]);
    }
    await frame();
    return { ms: performance.now() - t0, sheets: numbers, drawn: Object.fromEntries(drawn), renders: renders() };
  })();
}

const LINES = '[data-testid="takeoff-line"]';

// In the page: the Takeoff tab (a header tab since EZD-3068, else the left panel's) clicked; false when neither shows.
// Before EZD-3068 the left panel shows on Plan only, so Plan is chosen when there is no Takeoff tab yet (the caller
// asks again).
function openTakeoff() {
  const views = [...document.querySelectorAll('nav[aria-label="Views"] button')];
  const tab =
    views.find((b) => b.textContent?.trim() === 'Takeoff') ??
    document.querySelector('[data-testid="left-panel-tab-takeoff"]');
  if (!tab) {
    views.find((b) => b.textContent?.trim() === 'Plan')?.click();
    return false;
  }
  tab.click();
  return true;
}

// In the page: the takeoff lines' text.
function linesText(selector) {
  return [...document.querySelectorAll(selector)].map((r) => r.textContent).join('\n');
}

// In the page: one recessed light (the lowest id) removed through the editor's store, until the takeoff lines change,
// plus the frame that puts them on screen. The house has no room objects, so its takeoff lines are counts; one light
// fewer changes its count line. Returns the time, the light and the lines that changed.
function removeLight({ selector, limitMs }) {
  const w = window;
  const light = w.__ezdraftEditor
    .objects()
    .filter((o) => o.type === 'device' && o.data?.attributes?.kind === 'recessed_light')
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  if (!light) return Promise.resolve({ error: 'no_light' });
  const rows = () => [...document.querySelectorAll(selector)].map((r) => r.textContent);
  const before = rows();
  const text = before.join('\n');
  return new Promise((resolve) => {
    let done = false;
    let t0 = 0;
    let timer = 0;
    const observer = new MutationObserver(() => {
      if (done || rows().join('\n') === text) return;
      requestAnimationFrame(() => {
        const after = rows();
        finish({ ms: performance.now() - t0, object: light.id, changed: after.filter((r) => !before.includes(r)).length });
      });
    });
    const finish = (out) => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(timer);
      resolve(out);
    };
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    timer = setTimeout(() => finish({ error: 'takeoff_not_updated', object: light.id }), limitMs);
    t0 = performance.now();
    w.__ezdraftEditor.edit([{ id: light.id, value: null }]);
  });
}

async function takeoff(page) {
  await page
    .waitForFunction(openTakeoff, null, { timeout: STEP_MS, polling: 100 })
    .catch(() => {
      throw new Error('no takeoff tab');
    });
  await page.waitForFunction((s) => document.querySelectorAll(s).length > 0, LINES, {
    timeout: STEP_MS,
    polling: 100,
  });
  // The lines hold still for STEADY_MS, so the run timed is the edit's own.
  const until = Date.now() + STEP_MS;
  let last = await page.evaluate(linesText, LINES);
  let since = Date.now();
  while (Date.now() - since < STEADY_MS) {
    if (Date.now() > until) throw new Error('takeoff lines never steady');
    await new Promise((r) => setTimeout(r, 100));
    const now = await page.evaluate(linesText, LINES);
    if (now !== last) {
      last = now;
      since = Date.now();
    }
  }
  const out = await page.evaluate(removeLight, { selector: LINES, limitMs: STEP_MS });
  if (out.error !== undefined) throw new Error(out.error);
  return out;
}

/**
 * Runs the house steps in `context` with `profile`'s CPU throttle. Returns every value it could take; a step that
 * fails leaves its value out and names its error.
 */
export async function runHouse(context, baseUrl, url, profile) {
  const projectId = projectOf(url);
  if (projectId === null) return { error: 'no_house_project' };
  const out = { errors: {} };
  await context.addInitScript(watchSelectors, [EDITOR_READY, PLAN_READY_SELECTOR]);
  const page = await context.newPage();
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      out.errors[name] = String(e?.message ?? e).split('\n')[0];
    }
  };
  try {
    await applyCpuThrottle(context, page, profile.cpuThrottleRate);
    await step('open', async () => {
      await openEditor(page, `${baseUrl}${url}`);
      out.opened = true;
    });
    if (out.opened !== true) return out;
    await step('pdf-export', async () => {
      out.pdf = await exportPdf(context, page, projectId);
    });
    await step('sheets', async () => {
      const r = await page.evaluate(regenerateSheets, { quiet: QUIET_FRAMES, limitMs: STEP_MS });
      if (r.error !== undefined) throw new Error(r.sheet === undefined ? r.error : `${r.error} ${r.sheet}`);
      out.sheets = r;
    });
    await step('takeoff', async () => {
      out.takeoff = await takeoff(page);
    });
  } finally {
    await page.close();
  }
  return out;
}

const ms = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : null);

/** The InputRow fields of one house row (by its id) from one run's outcome. */
export function houseInput(id, run, profileName) {
  const details = { profile: profileName };
  if (!run || run.unexpected) return { error: 'unexpected_error', details };
  if (run.error !== undefined) return { error: run.error, details };
  const missing = (step) => ({ error: 'step_failed', details: { ...details, step, message: run.errors?.[step] ?? null } });
  switch (id) {
    case 'sheets-regenerate-ms': {
      const s = run.sheets;
      if (!s || typeof s.ms !== 'number') return missing('sheets');
      return { value: ms(s.ms), details: { ...details, sheets: s.sheets, drawn: s.drawn, renders: s.renders } };
    }
    case 'pdf-export-full-set-ms': {
      const p = run.pdf;
      if (!p || typeof p.ms !== 'number') return missing('pdf-export');
      const { jobId, kind, files, sheets, bytes, pages, textPages, fonts, images } = p;
      return {
        value: p.ms,
        details: { ...details, jobId, kind, files, sheets, bytes, pages, textPages, fonts, images },
      };
    }
    case 'takeoff-update-ms': {
      const t = run.takeoff;
      if (!t || typeof t.ms !== 'number') return missing('takeoff');
      return { value: ms(t.ms), details: { ...details, object: t.object, edit: TAKEOFF_EDIT, changed: t.changed } };
    }
    default:
      throw new Error(`no house value for ${id}`);
  }
}
