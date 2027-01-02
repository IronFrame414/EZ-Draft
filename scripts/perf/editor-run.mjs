// EZD-1701 (AC-EZD-1701-1; vault/build/assumptions/EZD-1701.md Settled; 11 Budgets, rules 2, 4, 6): the editor
// collector. It opens the benchmark project (3,000 objects, the 150,000-entity reference and 40 renders, seeded by
// app/e2e/perf-field-session.ts) in the real editor with the office session, and measures in one browser context:
//   open.cold      the first open in a fresh context (no HTTP cache, no device copy): navigation start to the plan ready
//   open.cached    the same page opened again in that context (cached files and the device copy)
//   draw-calls     the most draw calls in one plan frame through a zoom over the reference and its sharp redraw, with
//                  the frame's allowance: one per model batch (layer and kind), three per reference layer (lines,
//                  fills, text) and one per plan overlay (OVERLAY_DRAWS); the plan has no instanced symbols
//   tool-pick      the Wall tool's rail button pressed until it shows pressed on screen
//   tab-first-3d   the 3D tab clicked until the 3D scene's first frame (after the pointer's first move, as a person)
//   buffers        3D meshes rebuilt by moving one wall, against the objects that edit changed (rule 6; the edit also
//                  places that floor's auto dimensions, EZD-216, so it changes more than the wall)
//   tab-switch     Plan and then 3D again, each click until that view's next frame; the slower of the two
//   rows-per-save  model_object rows the wall's autosaves wrote (updated_seq changed), against the objects changed
//   autosave       the first of those saves' requests, sent to answered
//   first-cards    the Projects page: navigation start to the first project card
// Times are trend rows and the counts gate rows (budgets.mjs). Node built-ins and the page only.
// EZD-3157: the page helpers are exported for house-run.mjs.
import {
  applyCpuThrottle,
  HOOKS_PATH,
  PLAN_READY_SELECTOR,
  STEP_WAIT_MS,
  sweep,
  twoFrames,
  WHEEL_DELTA_PX,
  WHEEL_STEPS,
} from './pan-script.mjs';

/** Reference kinds each layer may draw: lines, fills and text (11 rule 4; EZD-901b "One draw call per layer"). */
export const REFERENCE_KINDS = 3;
/**
 * The plan's draws outside its batches (scene.ts): the grid, the text mesh, the hover highlight, the hover lines, the
 * selection's fill, openings and lines, the PDF underlay and the reference's cached quad.
 */
export const OVERLAY_DRAWS = 9;

const OPEN_MS = 120000;
const REFERENCE_MS = 120000;
const STEP_MS = 30000;
const SAVE_MS = 30000;
const SAMPLE_MS = 800;
// Longer than the outbox's 2 s wait after the last edit (EZD-120b), so a queued save is not missed.
const DRAIN_MS = 5000;

/** The draw calls a plan frame may make: one per batch and overlay, REFERENCE_KINDS per reference layer. */
export function allowedDrawCalls({ batches, referenceLayers }) {
  return batches + REFERENCE_KINDS * referenceLayers + OVERLAY_DRAWS;
}

/** Rows whose updated_seq changed between two loads (as the save test page counts them, EZD-120d). */
export function countWritten(before, after) {
  let n = 0;
  for (const [id, seq] of Object.entries(after)) if (before[id] !== seq) n++;
  return n;
}

/** The project id in an editor URL (`/projects/<id>`), or null. */
export function projectOf(url) {
  return /^\/projects\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(url)?.[1] ?? null;
}

// In the page: records when `selector` first matches, from navigation start, on window.__ezdPerfSeen[selector].
export function watchSelectors(selectors) {
  const w = window;
  w.__ezdPerfSeen = {};
  const check = () => {
    for (const s of selectors) {
      if (w.__ezdPerfSeen[s] === undefined && document.querySelector(s)) w.__ezdPerfSeen[s] = performance.now();
    }
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true });
  check();
}

export const EDITOR_READY = '[data-testid="editor-state"][data-editor-state="ready"]';
const FIRST_CARD = '[data-testid="project-card"]';

export async function seenAt(page, selector, timeout) {
  const handle = await page.waitForFunction(
    (s) => window.__ezdPerfSeen?.[s],
    selector,
    { timeout, polling: 50 },
  );
  return handle.jsonValue();
}

// Navigation start to the editor ready with its plan ready.
export async function openEditor(page, url) {
  await page.goto(url, { waitUntil: 'commit', timeout: OPEN_MS });
  const editor = await seenAt(page, EDITOR_READY, OPEN_MS);
  const plan = await seenAt(page, PLAN_READY_SELECTOR, OPEN_MS);
  return Math.max(editor, plan);
}

// In the page: the plan's frames through a 1.25x zoom and its settle, the most draw calls of one frame and the
// allowance's parts read at that frame.
function sampleDrawCalls(ms) {
  const w = window;
  const plan = w.__ezdraftPlan;
  const parts = () => ({
    batches: plan.drawn().batches.length,
    referenceLayers: w.__ezdraftReference?.stats().layers ?? 0,
  });
  const v = plan.handle.getView();
  plan.handle.setView({ x: v.x, y: v.y, ppi: v.ppi * 1.25 });
  const t0 = performance.now();
  let best = { drawCalls: -1, frames: 0, ...parts() };
  let frames = plan.stats().frames;
  const seen = [];
  return new Promise((resolve) => {
    const tick = () => {
      const s = plan.stats();
      if (s.frames !== frames) {
        frames = s.frames;
        seen.push(s.drawCalls);
        if (s.drawCalls > best.drawCalls) best = { drawCalls: s.drawCalls, frames: s.frames, ...parts() };
      }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else resolve({ ...best, sampled: seen.length });
    };
    requestAnimationFrame(tick);
  });
}

// In the page: a rail tool clicked until it shows pressed, plus the frame that puts it on screen.
function pickTool(id) {
  const button = document.querySelector(`[data-rail-tool="${id}"]`);
  if (!button) return Promise.resolve(null);
  const t0 = performance.now();
  button.click();
  return new Promise((resolve) => {
    const tick = () => {
      if (button.getAttribute('aria-pressed') === 'true') {
        requestAnimationFrame(() => resolve(performance.now() - t0));
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

// In the page: a view tab clicked until that view draws its next frame (3D: the scene shown with a new frame).
function switchTab(name) {
  const w = window;
  const button = [...document.querySelectorAll('nav[aria-label="Views"] button')].find(
    (b) => b.textContent === name,
  );
  if (!button) return Promise.resolve(null);
  const s3 = () => w.__ezdraft3d?.stats();
  const plan0 = w.__ezdraftPlan.stats().frames;
  const s0 = s3()?.frames ?? 0;
  const t0 = performance.now();
  button.click();
  return new Promise((resolve) => {
    const tick = () => {
      const s = s3();
      const done =
        name === '3D' ? s !== undefined && s.shown && s.frames > s0 : w.__ezdraftPlan.stats().frames > plan0;
      if (done) resolve(performance.now() - t0);
      else requestAnimationFrame(tick);
    };
    tick();
  });
}

/**
 * The wall the edit moves: benchmark object 562 (geometry benchmarkObjectId(562)), the wall the EZD-237 benchmark run
 * drags and AC-EZD-1001a-1's test moves; an interior wall, so the move changes that wall alone.
 */
export const BENCHMARK_WALL = `b0000000-0000-4000-8000-${(562).toString(16).padStart(12, '0')}`;

// In the page: one wall moved 12" east through the editor's store; the 3D meshes built by it and the ids it changed.
function moveWall(wallId) {
  const w = window;
  const wall = w.__ezdraftEditor.objects().find((o) => o.id === wallId && o.type === 'wall');
  if (!wall) return null;
  const g = wall.data.geometry;
  const before = w.__ezdraft3d.stats().built;
  const { id, ...value } = wall;
  const changed = w.__ezdraftEditor.edit([
    {
      id,
      value: {
        ...value,
        data: {
          ...wall.data,
          geometry: { ...g, start: { x: g.start.x + 12, y: g.start.y }, end: { x: g.end.x + 12, y: g.end.y } },
        },
      },
    },
  ]);
  return { built: w.__ezdraft3d.stats().built - before, changed: changed.length, wall: id };
}

// In the page: each object's updated_seq from the load route.
async function seqs(projectId) {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/model`);
  if (res.status !== 200) return null;
  const body = await res.json();
  return Object.fromEntries(body.objects.map((o) => [o.id, o.updatedSeq]));
}

const SAVE_PATH = /\/api\/projects\/[^/]+\/objects$/;

/**
 * Runs the editor steps in `context` with `profile`'s CPU throttle. Returns every value it could take; a step that
 * fails leaves its value out and names its error.
 */
export async function runEditor(context, baseUrl, url, profile, firstCardsUrl = '/') {
  const projectId = projectOf(url);
  if (projectId === null) return { error: 'no_benchmark_project' };
  const out = { errors: {} };
  await context.addInitScript(watchSelectors, [EDITOR_READY, PLAN_READY_SELECTOR, FIRST_CARD]);
  const page = await context.newPage();
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      out.errors[name] = String(e?.message ?? e).split('\n')[0];
    }
  };
  try {
    const cdp = await applyCpuThrottle(context, page, profile.cpuThrottleRate);
    void cdp;
    const full = `${baseUrl}${url}`;
    await step('open', async () => {
      out.openCold = await openEditor(page, full);
      // The device copy is written once the editor has loaded; open again from it.
      out.openCached = await openEditor(page, full);
    });
    if (out.openCached === undefined) return out;
    await step('reference', async () => {
      await page.waitForFunction(() => (window.__ezdraftReference?.stats().layers ?? 0) > 0, null, {
        timeout: REFERENCE_MS,
        polling: 200,
      });
    });
    await step('draw-calls', async () => {
      out.draw = await page.evaluate(sampleDrawCalls, SAMPLE_MS);
    });
    await step('tool-pick', async () => {
      out.toolPick = await page.evaluate(pickTool, 'wall');
      await page.keyboard.press('Escape');
      await page.evaluate(pickTool, 'select');
    });
    await step('tab-first-3d', async () => {
      const box = await page.getByTestId('plan-canvas').boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForFunction(() => window.__ezdraftEditor?.scene3dLoaded(), null, {
        timeout: STEP_MS,
        polling: 100,
      });
      out.tabFirst3d = await page.evaluate(switchTab, '3D');
    });
    await step('edit', async () => {
      const before = await page.evaluate(seqs, projectId);
      const saved = page.waitForResponse(
        (r) => r.request().method() === 'POST' && SAVE_PATH.test(new URL(r.url()).pathname),
        { timeout: SAVE_MS },
      );
      const edit = await page.evaluate(moveWall, BENCHMARK_WALL);
      if (edit === null) throw new Error('no wall');
      out.edit = edit;
      const response = await saved;
      await response.finished();
      const t = response.request().timing();
      out.autosave = t.responseEnd >= 0 ? t.responseEnd : null;
      out.saveStatus = response.status();
      // The edit's changes may go in several saves (one in flight at a time): wait until none follows for DRAIN_MS.
      out.saves = 1;
      for (;;) {
        const next = await page
          .waitForResponse(
            (r) => r.request().method() === 'POST' && SAVE_PATH.test(new URL(r.url()).pathname),
            { timeout: DRAIN_MS },
          )
          .catch(() => null);
        if (next === null) break;
        await next.finished();
        out.saves += 1;
        if (next.status() !== 200) out.saveStatus = next.status();
      }
      const after = await page.evaluate(seqs, projectId);
      if (before === null || after === null) throw new Error('model load failed');
      out.rows = countWritten(before, after);
    });
    await step('tab-switch', async () => {
      const toPlan = await page.evaluate(switchTab, 'Plan');
      const to3d = await page.evaluate(switchTab, '3D');
      out.tabSwitch = { plan: toPlan, threeD: to3d };
    });
    await step('first-cards', async () => {
      await page.goto(`${baseUrl}${firstCardsUrl}`, { waitUntil: 'commit', timeout: OPEN_MS });
      out.firstCards = await seenAt(page, FIRST_CARD, OPEN_MS);
    });
  } finally {
    await page.close();
  }
  return out;
}

const ms = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : null);

/** The InputRow fields of one editor row (by its id's head) from one run's outcome. */
export function editorInput(id, run, profileName) {
  const details = { profile: profileName };
  if (!run || run.unexpected) return { error: 'unexpected_error', details };
  if (run.error !== undefined) return { error: run.error, details };
  const missing = (step) => ({ error: 'step_failed', details: { ...details, step, message: run.errors?.[step] ?? null } });
  switch (id.split(':')[0]) {
    case 'draw-calls-per-frame': {
      if (!run.draw || run.draw.drawCalls < 0) return missing('draw-calls');
      const { drawCalls, batches, referenceLayers, sampled } = run.draw;
      return {
        value: drawCalls,
        details: { ...details, allowed: allowedDrawCalls({ batches, referenceLayers }), batches, referenceLayers, sampled },
      };
    }
    case 'buffers-rebuilt-per-edit':
      if (!run.edit) return missing('edit');
      return { value: run.edit.built, details: { ...details, changed: run.edit.changed, object: run.edit.wall } };
    case 'rows-written-per-save':
      if (typeof run.rows !== 'number') return missing('edit');
      return {
        value: run.rows,
        details: { ...details, changed: run.edit.changed, saves: run.saves, saveStatus: run.saveStatus },
      };
    case 'autosave-ms':
      if (typeof run.autosave !== 'number') return missing('edit');
      return { value: ms(run.autosave), details };
    case 'project-open-ms':
      if (typeof run.openCached !== 'number') return missing('open');
      return { value: ms(run.openCached), details };
    case 'project-open-cold-ms':
      if (typeof run.openCold !== 'number') return missing('open');
      return { value: ms(run.openCold), details };
    case 'tool-pick-ms':
      if (typeof run.toolPick !== 'number') return missing('tool-pick');
      return { value: ms(run.toolPick), details: { ...details, tool: 'wall' } };
    case 'tab-first-3d-ms':
      if (typeof run.tabFirst3d !== 'number') return missing('tab-first-3d');
      return { value: ms(run.tabFirst3d), details };
    case 'tab-switch-ms': {
      const t = run.tabSwitch;
      if (!t || typeof t.plan !== 'number' || typeof t.threeD !== 'number') return missing('tab-switch');
      return { value: ms(Math.max(t.plan, t.threeD)), details: { ...details, plan: ms(t.plan), threeD: ms(t.threeD) } };
    }
    case 'projects-first-cards-ms':
      if (typeof run.firstCards !== 'number') return missing('first-cards');
      return { value: ms(run.firstCards), details };
    default:
      throw new Error(`no editor value for ${id}`);
  }
}

// EZD-3156 (AC-EZD-3156-2, -3; 2.5D build spec "Performance targets for one floor of a house (about 40 walls and 300
// items)": "Plan or elevation redraw after an edit: Under 50 ms", "3D rebuild after an edit: Under 200 ms";
// vault/build/assumptions/EZD-3156.md): the redraw collector. It opens the seeded one-floor house (EZD-3002, 40 walls
// and 300 items) in the real editor with the office session and moves one hosted item, a wall device, REDRAW_STEP_IN
// along its wall through the editor's store, once with each view shown: the Elevation tab on that device's wall face,
// then Plan, then 3D. Each time runs from the edit to the end of the first frame that shows it (the frame's work done:
// a task queued from the frame's requestAnimationFrame runs after it):
//   redraw.elevation  the device's drawing on the face has moved (its data-x)
//   redraw.plan       the plan has uploaded a buffer and drawn a frame since the edit
//   rebuild.3d        the 3D scene has built a mesh and drawn a frame since the edit
// The 3D edit's meshes built, against the objects it changed, are the house's buffers-per-edit row (rule 6). Before the
// edits the plan is panned and zoomed as the pan collector does (a right-button sweep, a Space sweep, the wheel in and
// out), and the React commits in it are the house's react-commits.pan row (11 rule 4).
// Before each edit the view holds still for REDRAW_QUIET_MS, so a frame still coming from the tab click is not timed.

/** How far the hosted item moves along its wall at each edit, in inches (the next edit moves it back). */
export const REDRAW_STEP_IN = 6;
/** How long a view holds still (no frame drawn, nothing redrawn) before its edit. */
export const REDRAW_QUIET_MS = 500;
const REDRAW_MS = 30000;

// In the page: the hosted item the edit moves: the lowest-id wall device. Its id and the wall face it is on.
function pickHostedItem() {
  const device = window.__ezdraftEditor
    .objects()
    .filter((o) => o.type === 'device' && o.data?.geometry?.host?.kind === 'wall')
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  if (!device) return null;
  const host = device.data.geometry.host;
  return { id: device.id, wallId: host.wallId, side: host.side, kind: device.data.attributes?.kind ?? null };
}

// In the page: the Elevation tab opened on the wall face of `item` until that device is drawn there.
function openElevationFace(item) {
  const same = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
  const views = [...document.querySelectorAll('nav[aria-label="Views"] button')];
  const tab = views.find((b) => b.textContent?.trim() === 'Elevation');
  if (!tab) return false;
  if (tab.getAttribute('aria-pressed') !== 'true' && tab.getAttribute('aria-current') !== 'page') tab.click();
  const faces = [...document.querySelectorAll('[data-testid="elevation-face"]')];
  const face =
    faces.find((f) => same(f.getAttribute('data-wall-id'), item.wallId) && f.getAttribute('data-side') === item.side) ??
    faces.find((f) => same(f.getAttribute('data-wall-id'), item.wallId));
  if (!face) return false;
  if (face.getAttribute('aria-current') !== 'true') face.click();
  return [...document.querySelectorAll('[data-testid="elevation-device"]')].some((d) =>
    same(d.getAttribute('data-object-id'), item.id),
  );
}

// In the page: whether the 3D scene is shown with a frame drawn.
function shown3d() {
  const s = window.__ezdraft3d?.stats();
  return s !== undefined && s.shown && s.frames > 0;
}

// In the page: hosted item `id` moved `dx` inches along its wall (its host's offset; a wall device keeps no plan
// point, as geometry moveDevicePlace) while `view` is shown, timed from the edit to the end of the first frame that
// shows it. Waits `quietMs` of stillness first.
function timeRedraw({ view, id, dx, quietMs, limitMs }) {
  const w = window;
  const same = (a) => typeof a === 'string' && a.toLowerCase() === id.toLowerCase();
  // The end of the next frame: a task queued from its requestAnimationFrame runs once the frame is drawn.
  const frameDone = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const device = w.__ezdraftEditor.objects().find((o) => same(o.id));
  const host = device?.data?.geometry?.host;
  if (!device || device.type !== 'device' || host?.kind !== 'wall') return Promise.resolve({ error: 'no_hosted_item' });
  const elevationX = () =>
    [...document.querySelectorAll('[data-testid="elevation-device"]')]
      .find((d) => same(d.getAttribute('data-object-id')))
      ?.getAttribute('data-x') ?? null;
  const plan = () => w.__ezdraftPlan.stats();
  const scene = () => w.__ezdraft3d?.stats();
  // What changes when the view draws anything: the plan's and the 3D's frames, the elevation's drawing.
  const mark = () =>
    view === 'plan'
      ? String(plan().frames)
      : view === '3d'
        ? String(scene()?.frames ?? -1)
        : (document.querySelector('[data-testid="elevation-device"]')?.closest('svg')?.innerHTML ?? '');
  return (async () => {
    const until = performance.now() + limitMs;
    let last = mark();
    let since = performance.now();
    while (performance.now() - since < quietMs) {
      if (performance.now() > until) return { error: 'never_still' };
      await frameDone();
      const now = mark();
      if (now !== last) {
        last = now;
        since = performance.now();
      }
    }
    const x0 = elevationX();
    const p0 = plan();
    const s0 = scene();
    if (view === 'elevation' && x0 === null) return { error: 'not_drawn' };
    if (view === '3d' && s0 === undefined) return { error: 'no_3d' };
    const done = () => {
      if (view === 'elevation') return elevationX() !== x0;
      if (view === 'plan') {
        const p = plan();
        return p.bufferUploads > p0.bufferUploads && p.frames > p0.frames;
      }
      const s = scene();
      return s.built > s0.built && s.frames > s0.frames;
    };
    const { id: key, ...value } = device;
    const geometry = { host: { ...host, offset: host.offset + dx } };
    const t0 = performance.now();
    const changed = w.__ezdraftEditor.edit([{ id: key, value: { ...value, data: { ...device.data, geometry } } }]);
    // Where the time goes: the edit call itself, and the start of the next frame.
    const editMs = performance.now() - t0;
    let frameStartMs = null;
    requestAnimationFrame(() => {
      frameStartMs = performance.now() - t0;
    });
    for (;;) {
      await frameDone();
      if (done()) break;
      if (performance.now() > until) return { error: 'not_redrawn' };
    }
    const ms = performance.now() - t0;
    const s = scene();
    return {
      ms,
      editMs,
      frameStartMs,
      changed: changed.length,
      uploads: plan().bufferUploads - p0.bufferUploads,
      built: s0 === undefined ? null : s.built - s0.built,
      rebuilt: s === undefined ? null : s.lastRebuilt,
    };
  })();
}

// The house plan panned and zoomed as the pan collector's gesture (pan-script.mjs runPan): the React commits in it.
async function panCommits(page) {
  const box = await page.getByTestId('plan-canvas').boundingBox();
  if (!box) throw new Error('no plan canvas');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // The move to the start and any commit it causes land before the count starts.
  await page.mouse.move(cx, cy);
  await twoFrames(page);
  const start = await page.evaluate(() => ({ commits: window.__EZD_PERF__.commits, renderers: window.__EZD_PERF__.renderers }));
  let pointerMoves = 0;
  await page.mouse.down({ button: 'right' });
  pointerMoves += await sweep(page, cx, cy);
  await page.mouse.up({ button: 'right' });
  await page.keyboard.down('Space');
  await page.mouse.down();
  pointerMoves += await sweep(page, cx, cy);
  await page.mouse.up();
  await page.keyboard.up('Space');
  let wheelSteps = 0;
  for (const delta of [-WHEEL_DELTA_PX, WHEEL_DELTA_PX]) {
    for (let k = 0; k < WHEEL_STEPS; k++) {
      await page.mouse.wheel(0, delta);
      wheelSteps++;
      await page.waitForTimeout(STEP_WAIT_MS);
    }
  }
  await twoFrames(page);
  const end = await page.evaluate(() => ({ commits: window.__EZD_PERF__.commits, renderers: window.__EZD_PERF__.renderers }));
  return { commits: end.commits - start.commits, renderers: end.renderers, pointerMoves, wheelSteps };
}

/**
 * EZD-3156: runs the redraw steps on the house in `context` with `profile`'s CPU throttle. Returns every value it
 * could take; a step that fails leaves its value out and names its error.
 */
export async function runRedraw(context, baseUrl, url, profile) {
  if (projectOf(url) === null) return { error: 'no_house_project' };
  const out = { errors: {} };
  await context.addInitScript(watchSelectors, [EDITOR_READY, PLAN_READY_SELECTOR]);
  // The React commit counter the pan collector reads (page-hooks.browser.js).
  await context.addInitScript({ path: HOOKS_PATH });
  const page = await context.newPage();
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      out.errors[name] = String(e?.message ?? e).split('\n')[0];
    }
  };
  const timed = async (view, dx) => {
    const r = await page.evaluate(timeRedraw, {
      view,
      id: out.item.id,
      dx,
      quietMs: REDRAW_QUIET_MS,
      limitMs: REDRAW_MS,
    });
    if (r.error !== undefined) throw new Error(r.error);
    return r;
  };
  try {
    await applyCpuThrottle(context, page, profile.cpuThrottleRate);
    await step('open', async () => {
      await openEditor(page, `${baseUrl}${url}`);
      out.item = await page.evaluate(pickHostedItem);
      if (out.item === null) throw new Error('no hosted item');
      // The pointer's first move over the plan, as a person's (the lazy 3D loads after it, as tab-first-3d).
      const box = await page.getByTestId('plan-canvas').boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    });
    if (!out.item) return out;
    // Before any edit, so no autosave (2 s after an edit, EZD-120b) lands in it, and after the lazy 3D has loaded.
    await step('pan', async () => {
      await page.waitForFunction(() => window.__ezdraftEditor?.scene3dLoaded(), null, {
        timeout: STEP_MS,
        polling: 100,
      });
      await page.waitForTimeout(REDRAW_QUIET_MS);
      out.pan = await panCommits(page);
    });
    await step('elevation', async () => {
      await page.waitForFunction(openElevationFace, out.item, { timeout: STEP_MS, polling: 100 });
      out.elevation = await timed('elevation', REDRAW_STEP_IN);
    });
    await step('plan', async () => {
      const toPlan = await page.evaluate(switchTab, 'Plan');
      if (toPlan === null) throw new Error('no plan tab');
      out.plan = await timed('plan', -REDRAW_STEP_IN);
    });
    await step('3d', async () => {
      await page.waitForFunction(() => window.__ezdraftEditor?.scene3dLoaded(), null, {
        timeout: STEP_MS,
        polling: 100,
      });
      const to3d = await page.evaluate(switchTab, '3D');
      if (to3d === null) throw new Error('no 3D tab');
      await page.waitForFunction(shown3d, null, { timeout: STEP_MS, polling: 100 });
      out.threeD = await timed('3d', REDRAW_STEP_IN);
    });
  } finally {
    await page.close();
  }
  return out;
}

/** EZD-3156: the InputRow fields of one redraw row (by its id) from one run's outcome. */
export function redrawInput(id, run, profileName) {
  const details = { profile: profileName };
  if (!run || run.unexpected) return { error: 'unexpected_error', details };
  if (run.error !== undefined) return { error: run.error, details };
  const missing = (step) => ({ error: 'step_failed', details: { ...details, step, message: run.errors?.[step] ?? null } });
  const item = run.item ? { object: run.item.id, kind: run.item.kind, moveIn: REDRAW_STEP_IN } : {};
  const split = (r) => ({ editMs: ms(r.editMs), frameStartMs: ms(r.frameStartMs) });
  switch (id) {
    case 'plan-redraw-ms':
      if (typeof run.plan?.ms !== 'number') return missing('plan');
      return { value: ms(run.plan.ms), details: { ...details, ...item, ...split(run.plan), uploads: run.plan.uploads } };
    case 'elevation-redraw-ms':
      if (typeof run.elevation?.ms !== 'number') return missing('elevation');
      return {
        value: ms(run.elevation.ms),
        details: { ...details, ...item, ...split(run.elevation), wall: run.item.wallId, side: run.item.side },
      };
    case '3d-rebuild-ms':
      if (typeof run.threeD?.ms !== 'number') return missing('3d');
      return { value: ms(run.threeD.ms), details: { ...details, ...item, ...split(run.threeD), built: run.threeD.built } };
    case 'buffers-rebuilt-per-edit:house':
      if (typeof run.threeD?.built !== 'number') return missing('3d');
      return {
        value: run.threeD.built,
        details: { ...details, changed: run.threeD.changed, ...item, rebuilt: run.threeD.rebuilt },
      };
    case 'react-commits-pan:house': {
      const p = run.pan;
      if (!p || typeof p.commits !== 'number') return missing('pan');
      const more = { ...details, renderers: p.renderers, pointerMoves: p.pointerMoves, wheelSteps: p.wheelSteps };
      return p.renderers >= 1 ? { value: p.commits, details: more } : { error: 'react_not_detected', details: more };
    }
    default:
      throw new Error(`no redraw value for ${id}`);
  }
}
