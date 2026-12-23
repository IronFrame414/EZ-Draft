// EZD-1613 (S19 Decision 3 "Takeoff recomputes in the browser from the working copy while the Takeoff panel is open; a
// snapshot is stored with every sent version"; S19 States; vault/build/assumptions/EZD-1613.md Settled "Source picker",
// "Unit cost and Cost columns", "States"): what the Takeoff screen reads.
// - Working copy: the takeoff worker (workers/takeoff.worker.ts, EZD-1611a) runs on the open model's objects with the
//   effective Defaults, again after each model or Defaults change (a short wait first, so a drag is one run). Where no
//   Worker exists (tests), the same function runs in the page. The job module loads when the screen first computes
//   (its own chunk, named by the screen's code rather than the editor's first load, CLAUDE.md rule 11).
// - A sent version: its stored takeoff through /api/projects/[id]/takeoff?version=<id>.
// - The newest stored takeoff, for "{n} lines differ from {label}".
// - The sent versions for the source picker (the Versions list, EZD-122); they need a connection.
// - With See company costs only: each catalog item's unit cost, the project's price snapshot (EZD-1608) first, else
//   the catalog's (both routes already leave money out for members without the switch).
// - EZD-2179: the catalog items' coverage per box (GET /api/catalog?view=specs, the page's one copy), so a tile line
//   whose finish item has one divides by it; the takeoff runs again when the specs arrive.
// - EZD-3097: the working copy runs in the screen's scope (all work by default, or new work only), again when it
//   changes; a sent version's stored takeoff is all work.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TakeoffScope } from '@ezdraft/geometry/takeoff';
import { createWorkerPool, type WorkerPool } from '../../editor/workers/worker-pool';
import type { FeatureReady } from '../../editor/features/types';
import { sharedCatalogSpecs, tileBoxCoverage } from '../../lib/catalog/catalog-specs';
import { fetchVersions, type VersionRow } from '../../lib/versions/versions';
import { viewLinesOf, type TakeoffViewLine } from '../../lib/takeoff/takeoff-lines';
import type { TakeoffUi, TakeoffUiState } from '../../lib/takeoff/takeoff-ui';

export type TakeoffPartProps = {
  readonly ui: TakeoffUi;
  readonly ready: FeatureReady;
  readonly projectId: string;
  readonly mayEdit: boolean;
  readonly canSeeCosts: boolean;
  /** EZD-1615: the viewer holds Export (the table's Export CSV). */
  readonly canExport?: boolean;
};

export const RECOMPUTE_WAIT_MS = 250;

export function useTakeoffUi(ui: TakeoffUi): TakeoffUiState {
  return useSyncExternalStore(ui.subscribe, ui.get, ui.get);
}

type TakeoffJob = typeof import('../../workers/takeoff-job');

let pool: WorkerPool | null = null;
/** Runs the takeoff: in the worker pool, or in the page itself where there is no Worker. */
function runIn(job: TakeoffJob, input: unknown): Promise<unknown> {
  if (typeof Worker === 'undefined') return Promise.resolve().then(() => job.runTakeoff(input));
  pool ??= createWorkerPool({
    size: 1,
    create: () =>
      new Worker(new URL('../../workers/takeoff.worker.ts', import.meta.url), { type: 'module' }),
  });
  return pool.run(job.TAKEOFF_JOB, input);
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
): unknown {
  const { defaults } = ready.session;
  return {
    objects: storedObjects(ready),
    settings: {
      ...job.takeoffSettingsFrom((key) => defaults.get()[key]),
      tileBoxSqFtByItem: tileBoxCoverage(sharedCatalogSpecs.get()),
    },
    scope,
  };
}

/** The working copy's takeoff in `scope`, kept up to date while `on`. */
function useLiveTakeoff(
  ui: TakeoffUi,
  ready: FeatureReady,
  on: boolean,
  scope: TakeoffScope,
): void {
  useEffect(() => {
    if (!on) return;
    const { store, defaults } = ready.session;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let run = 0;
    let live = true;
    const compute = () => {
      timer = null;
      const mine = ++run;
      import('../../workers/takeoff-job')
        .then((job) => runIn(job, liveTakeoffInput(job, ready, scope)))
        .then(
          (out) => {
            if (!live || mine !== run || ui.get().source.kind !== 'live') return;
            ui.update({
              status: 'ready',
              lines: viewLinesOf(Array.isArray(out) ? out : []),
              computedAt: new Date().toISOString(),
            });
          },
          () => {
            if (live && mine === run && ui.get().source.kind === 'live')
              ui.update({ status: 'failed' });
          },
        );
    };
    const later = () => {
      if (timer !== null) clearTimeout(timer);
      ui.update({ status: 'computing' });
      timer = setTimeout(compute, RECOMPUTE_WAIT_MS);
    };
    ui.update({ status: 'computing' });
    compute();
    const offStore = store.subscribe(later);
    const offDefaults = defaults.subscribe(later);
    const offSpecs = sharedCatalogSpecs.subscribe(later);
    void sharedCatalogSpecs.load();
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
      offStore();
      offDefaults();
      offSpecs();
    };
  }, [ui, ready, on, scope]);
}

type StoredTakeoff = { versionId: string; computedAt: string; lines: unknown[] };

export async function readStoredTakeoff(
  projectId: string,
  versionId: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<StoredTakeoff | null | 'failed'> {
  const q = versionId === null ? '' : `?version=${encodeURIComponent(versionId)}`;
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/takeoff${q}`);
    if (!res.ok) return 'failed';
    const body = (await res.json()) as { takeoff?: StoredTakeoff | null };
    const t = body.takeoff;
    if (t === null || t === undefined) return null;
    return Array.isArray(t.lines) ? t : 'failed';
  } catch {
    return 'failed';
  }
}

/** A sent version's stored takeoff, while it is the source. */
function useVersionTakeoff(ui: TakeoffUi, projectId: string, versionId: string | null): void {
  useEffect(() => {
    if (versionId === null) return;
    let live = true;
    ui.update({ status: 'computing', lines: null, computedAt: null });
    void readStoredTakeoff(projectId, versionId).then((t) => {
      if (!live) return;
      if (t === 'failed' || t === null) ui.update({ status: 'failed' });
      else ui.update({ status: 'ready', lines: viewLinesOf(t.lines), computedAt: t.computedAt });
    });
    return () => {
      live = false;
    };
  }, [ui, projectId, versionId]);
}

/** The label of a sent version: its name, else "Version N". */
export const versionLabelOf = (
  row: Pick<VersionRow, 'label' | 'versionNo'>,
  t: (key: 'office.takeoff.version_no', p: { n: number }) => string,
): string => row.label ?? t('office.takeoff.version_no', { n: row.versionNo ?? 0 });

/**
 * The sent versions for the source picker, then the newest stored takeoff with its label for the "{n} lines differ"
 * count. Read once each time the table opens; both need a connection.
 */
function useSnapshots(ui: TakeoffUi, projectId: string, label: (row: VersionRow) => string): void {
  useEffect(() => {
    let live = true;
    void fetchVersions(projectId).then(async (r) => {
      if (!live) return;
      if (!r.ok) return ui.update({ snapshots: 'failed' });
      const sent = r.body.filter((v) => v.isSent);
      const snapshots = sent.map((v) => ({ id: v.id, label: label(v) }));
      ui.update({ snapshots });
      const t = await readStoredTakeoff(projectId, null);
      if (!live || t === 'failed') return;
      const row = t === null ? undefined : snapshots.find((v) => v.id === t.versionId);
      ui.update({
        newest:
          t === null || row === undefined
            ? null
            : { versionId: t.versionId, label: row.label, lines: viewLinesOf(t.lines) },
      });
    });
    return () => {
      live = false;
    };
    // `label` reads messages only; a new function each render must not read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui, projectId]);
}

/** Runs the screen's reads while the table shows. */
export function useTakeoffScreen(p: TakeoffPartProps, label: (row: VersionRow) => string): void {
  const state = useTakeoffUi(p.ui);
  const source = state.source;
  useLiveTakeoff(p.ui, p.ready, source.kind === 'live', state.scope);
  useVersionTakeoff(p.ui, p.projectId, source.kind === 'version' ? source.id : null);
  useSnapshots(p.ui, p.projectId, label);
}

/** Unit costs by catalog item (lower-case id), with See company costs only; empty without it or while not read. */
export function useUnitCosts(projectId: string, canSeeCosts: boolean): ReadonlyMap<string, number> {
  const [costs, setCosts] = useState<ReadonlyMap<string, number>>(() => new Map());
  useEffect(() => {
    if (!canSeeCosts) return;
    let live = true;
    const id = encodeURIComponent(projectId);
    const json = (url: string) =>
      fetch(url).then(
        (r) => (r.ok ? (r.json() as Promise<unknown>) : null),
        () => null,
      );
    void Promise.all([
      json(`/api/projects/${id}/price-snapshots`),
      json(`/api/catalog?project=${id}`),
    ]).then(([snaps, catalog]) => {
      if (!live) return;
      setCosts(unitCostsOf(snaps, catalog));
    });
    return () => {
      live = false;
    };
  }, [projectId, canSeeCosts]);
  return costs;
}

/** The project's price snapshot first, else the catalog item's own unit cost (Settled "Unit cost and Cost columns"). */
export function unitCostsOf(snaps: unknown, catalog: unknown): Map<string, number> {
  const out = new Map<string, number>();
  const list = (v: unknown, key: string): Record<string, unknown>[] => {
    const a = (v as Record<string, unknown> | null)?.[key];
    return Array.isArray(a) ? (a.filter((x) => typeof x === 'object' && x !== null) as never) : [];
  };
  for (const s of list(snaps, 'snapshots'))
    if (typeof s.itemId === 'string' && typeof s.unitCost === 'number')
      out.set(s.itemId.toLowerCase(), s.unitCost);
  for (const i of list(catalog, 'items')) {
    const id = typeof i.id === 'string' ? i.id.toLowerCase() : null;
    if (id !== null && !out.has(id) && typeof i.unitCost === 'number') out.set(id, i.unitCost);
  }
  return out;
}

export type { TakeoffViewLine };
