// EZD-3113 (2.5D build spec "Takeoff": "computed from the model on every change and never typed in"; AC-EZD-3113-2 to
// -4; vault/build/assumptions/EZD-3113.md): the working copy's takeoff, kept current for the page's life, whether the
// Takeoff tab is open or not.
// - Each model change (an edit, undo, redo or another user's change, all through the session's store), each Defaults
//   change, the catalog specs arriving (EZD-2179) and a change of the screen's scope (EZD-3097) start a run in the
//   takeoff worker (EZD-1611a) with no wait, one run at a time, the newest model next (lib/takeoff/takeoff-runs.ts).
//   Where no Worker exists (tests), the same function runs in the page.
// - While a sent version is the shown source, the working copy's answer is kept, not shown; it shows again when the
//   working copy is chosen again (or a new run starts when the model or scope changed meanwhile).
// - This module and the job load only after the editor's first load: on the first model change or when the Takeoff
//   tab opens (features/takeoff.tsx, CLAUDE.md rule 11).
// Replaces EZD-1613's recompute while the panel is open, 250 ms after a change.
// EZD-3134 (AC-EZD-3134-1 to -3; vault/build/assumptions/EZD-3134.md): the run also carries the project's selections'
// names and kinds (GET /api/projects/[id]/material-selections, read when the live takeoff starts, and again when the
// model names a selection the last read did not hold, such as one just made in the picker), never their data, links or
// prices. Their arrival starts a run, as the catalog specs' does.
import type { TakeoffScope } from '@ezdraft/geometry/takeoff';
import type { FeatureReady } from '../../editor/features/types';
import type { FeaturePage } from '../../editor/shared/feature-page';
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import { sharedCatalogSpecs, tileBoxCoverage } from '../../lib/catalog/catalog-specs';
import { viewLinesOf, type TakeoffViewLine } from '../../lib/takeoff/takeoff-view-lines';
import { createTakeoffRuns } from '../../lib/takeoff/takeoff-runs';
import type { TakeoffUi } from '../../lib/takeoff/takeoff-ui';
import { takeoffUiOf } from './takeoff-ui-of';

export type TakeoffJob = typeof import('../../workers/takeoff-job');

let pool: WorkerPool | null = null;
/** Runs the takeoff: in the worker pool, or in the page itself where there is no Worker. */
export function runIn(job: TakeoffJob, input: unknown): Promise<unknown> {
  if (typeof Worker === 'undefined') return Promise.resolve().then(() => job.runTakeoff(input));
  pool ??= createWorkerPool({
    size: 1,
    create: () =>
      new Worker(new URL('../../workers/takeoff.worker.ts', import.meta.url), { type: 'module' }),
  });
  return pool.run(job.TAKEOFF_JOB, input);
}

/** EZD-3134: each selection's name and kind by lower-case id, as the takeoff job reads them. */
export type TakeoffSelectionMap = Readonly<Record<string, { name: string; kind: string }>>;

export type TakeoffSelectionsSource = {
  get(): TakeoffSelectionMap;
  subscribe(listener: () => void): () => void;
  /** Reads the project's selections (one read at a time); a failed read keeps the last map. */
  load(): Promise<void>;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** EZD-3134: the project's selections' names and kinds, read through the EZD-3124 list route. */
export function createTakeoffSelections(fetcher: Fetch, projectId: string): TakeoffSelectionsSource {
  let current: TakeoffSelectionMap = {};
  let reading: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const read = async () => {
    try {
      const res = await fetcher(`/api/projects/${encodeURIComponent(projectId)}/material-selections`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const body = (await res.json()) as { selections?: unknown };
      if (!Array.isArray(body.selections)) return;
      const next: Record<string, { name: string; kind: string }> = {};
      for (const r of body.selections as unknown[]) {
        const row = r as { id?: unknown; name?: unknown; kind?: unknown } | null;
        if (
          typeof row?.id === 'string' &&
          typeof row.name === 'string' &&
          typeof row.kind === 'string'
        )
          next[row.id.toLowerCase()] = { name: row.name, kind: row.kind };
      }
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      current = next;
      for (const l of listeners) l();
    } catch {
      /* the last map known stays */
    }
  };
  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      reading ??= read().finally(() => {
        reading = null;
      });
      return reading;
    },
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** EZD-3134: the selection ids the model's slots, bands and area zones name, lower case. */
export function namedSelectionIds(objects: Iterable<{ readonly data: unknown }>): Set<string> {
  const out = new Set<string>();
  const take = (v: unknown) => {
    if (isRecord(v) && typeof v.selectionId === 'string') out.add(v.selectionId.toLowerCase());
  };
  for (const o of objects) {
    const a = isRecord(o.data) ? o.data.attributes : null;
    if (!isRecord(a)) continue;
    if (isRecord(a.materials)) Object.values(a.materials).forEach(take);
    for (const faces of [a.faces, a.faceAreas])
      if (isRecord(faces))
        for (const list of Object.values(faces)) if (Array.isArray(list)) list.forEach(take);
  }
  return out;
}

const storedObjects = (ready: FeatureReady) =>
  [...ready.session.store.getState().objects].map(([id, v]) => ({
    id,
    type: v.type,
    schema_version: v.schemaVersion,
    data: v.data,
  }));

/** The takeoff job's input for the working copy: its objects, the effective Defaults and the screen's scope. */
export function liveTakeoffInput(
  job: Pick<TakeoffJob, 'takeoffSettingsFrom'>,
  ready: FeatureReady,
  scope: TakeoffScope,
  selections: TakeoffSelectionMap = {},
): unknown {
  const { defaults } = ready.session;
  return {
    selections,
    objects: storedObjects(ready),
    settings: {
      ...job.takeoffSettingsFrom((key) => defaults.get()[key]),
      tileBoxSqFtByItem: tileBoxCoverage(sharedCatalogSpecs.get()),
    },
    scope,
  };
}

export type LiveTakeoffDeps = {
  readonly loadJob: () => Promise<TakeoffJob>;
  readonly run: (job: TakeoffJob, input: unknown) => Promise<unknown>;
  /** EZD-3134: the project's selections; without it the takeoff has no Selections lines. */
  readonly selections?: (projectId: string) => TakeoffSelectionsSource;
};

const DEPS: LiveTakeoffDeps = {
  loadJob: () => import('../../workers/takeoff-job'),
  run: runIn,
  selections: (projectId) => createTakeoffSelections((input, init) => fetch(input, init), projectId),
};

/** Keeps `ui`'s working copy lines current for `ready`'s session until the answer is called. */
export function startLiveTakeoff(
  ui: TakeoffUi,
  ready: FeatureReady,
  deps: LiveTakeoffDeps = DEPS,
): () => void {
  const { store, defaults } = ready.session;
  const selections = deps.selections?.(ready.session.model.project.id) ?? null;
  // The ids the model named that the last read did not hold, once each, so a missing row is read for only once.
  const askedFor = new Set<string>();
  const isLive = () => ui.get().source.kind === 'live';
  let latest: {
    scope: TakeoffScope;
    lines: TakeoffViewLine[];
    computedAt: string;
  } | null = null;
  let scope = ui.get().scope;
  let kind = ui.get().source.kind;

  const show = () => {
    if (latest !== null && isLive() && latest.scope === ui.get().scope)
      ui.update({ status: 'ready', lines: latest.lines, computedAt: latest.computedAt });
  };
  const runs = createTakeoffRuns<{ scope: TakeoffScope; out: unknown }>({
    run: () =>
      deps.loadJob().then((job) => {
        const s = ui.get().scope;
        const input = liveTakeoffInput(job, ready, s, selections?.get() ?? {});
        return deps.run(job, input).then((out) => ({ scope: s, out }));
      }),
    done: ({ scope: s, out }) => {
      latest = {
        scope: s,
        lines: viewLinesOf(Array.isArray(out) ? out : []),
        computedAt: new Date().toISOString(),
      };
      show();
    },
    failed: () => {
      latest = null;
      if (isLive()) ui.update({ status: 'failed' });
    },
  });
  const changed = () => {
    latest = null;
    if (isLive()) ui.update({ status: 'computing' });
    runs.poke();
  };

  const offUi = ui.subscribe(() => {
    const s = ui.get();
    if (s.scope === scope && s.source.kind === kind) return;
    const scopeChanged = s.scope !== scope;
    scope = s.scope;
    kind = s.source.kind;
    if (kind !== 'live') return;
    if (!scopeChanged && latest !== null && !runs.busy()) show();
    else changed();
  });
  // The store tells its listeners on every change of its state; only a change of the objects is a model change.
  let objects = store.getState().objects;
  const offStore = store.subscribe(() => {
    const now = store.getState().objects;
    if (now === objects) return;
    objects = now;
    changed();
    if (selections !== null) {
      const known = selections.get();
      const missing = [...namedSelectionIds(now.values())].filter(
        (id) => !Object.hasOwn(known, id) && !askedFor.has(id),
      );
      if (missing.length > 0) {
        for (const id of missing) askedFor.add(id);
        void selections.load();
      }
    }
  });
  const offDefaults = defaults.subscribe(changed);
  const offSpecs = sharedCatalogSpecs.subscribe(changed);
  const offSelections = selections?.subscribe(changed) ?? (() => {});
  changed();
  void sharedCatalogSpecs.load();
  void selections?.load();
  return () => {
    runs.stop();
    offUi();
    offStore();
    offDefaults();
    offSpecs();
    offSelections();
  };
}

// The live takeoff of each page's state, with the session it reads (the page makes a new `ready` each render; the
// session changes only when the editor opens again).
const running = new WeakMap<
  TakeoffUi,
  { session: FeatureReady['session']; stop: () => void }
>();

/** Starts `ui`'s live takeoff for `ready`'s session, once (a new session stops the old one's). */
export function ensureLiveTakeoff(ui: TakeoffUi, ready: FeatureReady, deps?: LiveTakeoffDeps): void {
  const now = running.get(ui);
  if (now?.session === ready.session) return;
  now?.stop();
  running.set(ui, { session: ready.session, stop: startLiveTakeoff(ui, ready, deps) });
}

/** Stops `ui`'s live takeoff when it reads `ready`'s session. */
export function stopLiveTakeoff(ui: TakeoffUi, ready: Pick<FeatureReady, 'session'>): void {
  const now = running.get(ui);
  if (now?.session !== ready.session) return;
  now.stop();
  running.delete(ui);
}

/** The feature's start (features/takeoff.tsx): the page's live takeoff, stopped by the answer. */
export function startPageTakeoff(page: FeaturePage, ready: FeatureReady): () => void {
  const ui = takeoffUiOf(page);
  ensureLiveTakeoff(ui, ready);
  return () => stopPageTakeoff(page, ready);
}

/** Stops the page's live takeoff when it reads `ready`'s session. */
export const stopPageTakeoff = (page: FeaturePage, ready: Pick<FeatureReady, 'session'>): void =>
  stopLiveTakeoff(takeoffUiOf(page), ready);
