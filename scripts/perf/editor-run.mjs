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
import { applyCpuThrottle, PLAN_READY_SELECTOR } from './pan-script.mjs';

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
