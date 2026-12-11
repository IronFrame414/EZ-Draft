// EZD-1110 (S08 Layout "Renders list for this angle (status pills)"; S08 States "Render pending (queued / running): row
// shows progress and estimated time; editor stays usable", "Render finished: ... row status Needs review", "Render
// failed: row shows error and Retry"; vault/build/assumptions/EZD-1110.md): the Renders list of the chosen angle, one per
// page's setup store. It reads the list route; while a row is pending or running it reads again every POLL_MS, so a
// finished render turns to Needs review without a reload. Retry puts a failed row back to pending.
import type { ValueStore } from '../../editor/shared/value-store';
import { createListeners } from '../../editor/shared/value-store';
import type { RenderListRow } from '../../server/renders/list';
import type { RenderTier } from '../../server/renders/renders';
import type { Angle, RenderSetupState } from './angle';

export type { RenderListRow };

export const POLL_MS = 5000;

export type RendersListState = {
  readonly status: 'loading' | 'ready' | 'failed';
  readonly rows: readonly RenderListRow[];
  /** The number the next render takes ("Render 3 · in setup"); null until read. */
  readonly nextRenderNo: number | null;
  /** The tiers the viewer may run: Retry shows only on those rows. */
  readonly retryTiers: readonly RenderTier[];
  /** The row whose Retry is being sent. */
  readonly retrying: string | null;
  /** The row whose Retry was refused. */
  readonly retryFailed: string | null;
  /** EZD-1714: the row whose Redo is being sent, and the row whose Redo was refused. */
  readonly redoing?: string | null;
  readonly redoFailed?: string | null;
  /** EZD-1714: why the Retry of `retryFailed` was refused, when it was a credit refusal (trial; would be an extra). */
  readonly retryRefusal?: 'render_trial' | 'render_extra_confirm' | null;
};

export type RendersList = {
  /** EZD-1111: the Render view of a row (S08b Entry points "Renders list row on Render setup (08)"). */
  viewHref(renderId: string): string;
  get(): RendersListState;
  subscribe(listener: () => void): () => void;
  /** Reads the angle's list (and keeps reading while a row runs). */
  load(angle: Angle | null): Promise<void>;
  retry(renderId: string): Promise<void>;
  /** EZD-1714: Redo of an extra render (its one free redo), with the same input and settings. */
  redo(renderId: string): Promise<void>;
  /** Stops reading (the list left the screen); the next load starts again. */
  stop(): void;
};

export type RendersListDeps = {
  projectId: string;
  fetchImpl?: typeof fetch;
  pollMs?: number;
};

/** The list route's query for an angle; '' for every render of the project (no angle chosen). */
export function angleQuery(angle: Angle | null): string {
  if (angle === null) return '';
  if (angle.kind === 'view') return `?cameraViewId=${encodeURIComponent(angle.cameraViewId)}`;
  if (angle.kind === 'photo') return `?sitePhotoId=${encodeURIComponent(angle.sitePhotoId)}`;
  return '?angle=camera';
}

export const isRunning = (r: Pick<RenderListRow, 'status'>): boolean =>
  r.status === 'pending' || r.status === 'running';

export function createRendersList(d: RendersListDeps): RendersList {
  let state: RendersListState = {
    status: 'loading',
    rows: [],
    nextRenderNo: null,
    retryTiers: [],
    retrying: null,
    retryFailed: null,
  };
  const listeners = createListeners();
  const set = (next: Partial<RendersListState>) => {
    state = { ...state, ...next };
    listeners.notify();
  };
  const fetchImpl = d.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const base = `/api/projects/${encodeURIComponent(d.projectId)}/renders`;
  const pollMs = d.pollMs ?? POLL_MS;
  let query: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let seq = 0;

  const stopPolling = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function read(q: string): Promise<void> {
    const mine = ++seq;
    stopPolling();
    try {
      const res = await fetchImpl(`${base}/list${q}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`http_${res.status}`);
      const body = (await res.json()) as {
        renders: RenderListRow[];
        nextRenderNo: number;
        retryTiers: RenderTier[];
      };
      if (mine !== seq) return;
      set({
        status: 'ready',
        rows: body.renders,
        nextRenderNo: body.nextRenderNo,
        retryTiers: body.retryTiers,
      });
    } catch {
      if (mine !== seq) return;
      set({ status: state.rows.length > 0 ? 'ready' : 'failed' });
    }
    if (state.rows.some(isRunning)) {
      timer = setTimeout(() => {
        if (query !== null) void read(query);
      }, pollMs);
    }
  }

  return {
    viewHref: (renderId) =>
      `/projects/${encodeURIComponent(d.projectId)}/renders/${encodeURIComponent(renderId)}`,
    get: () => state,
    subscribe: (l) => listeners.add(l),
    async load(angle) {
      const q = angleQuery(angle);
      if (q !== query) set({ status: 'loading', rows: [], retryFailed: null });
      query = q;
      await read(q);
    },
    async retry(renderId) {
      if (state.retrying !== null) return;
      set({ retrying: renderId, retryFailed: null, retryRefusal: null });
      let ok = false;
      let refusal: RendersListState['retryRefusal'] = null;
      try {
        const res = await fetchImpl(`${base}/${encodeURIComponent(renderId)}/retry`, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        ok = res.ok;
        if (!ok) {
          const code = await res
            .json()
            .then((b: { error?: { code?: unknown } }) => b?.error?.code)
            .catch(() => undefined);
          if (code === 'render_trial' || code === 'render_extra_confirm') refusal = code;
        }
      } catch {
        ok = false;
      }
      set({ retrying: null, retryFailed: ok ? null : renderId, retryRefusal: refusal });
      if (query !== null) await read(query);
    },
    async redo(renderId) {
      if (state.redoing) return;
      set({ redoing: renderId, redoFailed: null });
      let ok = false;
      try {
        const res = await fetchImpl(base, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ step: 'redo', renderId }),
        });
        ok = res.ok;
      } catch {
        ok = false;
      }
      set({ redoing: null, redoFailed: ok ? null : renderId });
      if (query !== null) await read(query);
    },
    stop() {
      seq += 1;
      stopPolling();
    },
  };
}

// One per page's setup store.
const perSetup = new WeakMap<ValueStore<RenderSetupState>, RendersList>();

export function rendersListFor(
  projectId: string,
  setup: ValueStore<RenderSetupState>,
): RendersList {
  let list = perSetup.get(setup);
  if (list === undefined) {
    list = createRendersList({ projectId });
    perSetup.set(setup, list);
  }
  return list;
}
