// EZD-1414 (vault/build/assumptions/EZD-1414.md Settled "The list", "How a conflict leaves the list"): the Field
// conflicts list's shared state (the left panel list and the pin marker over the plan read one store per editor page),
// its two requests and "Show on plan". No React here beyond the hook.
import { useSyncExternalStore } from 'react';
import {
  fieldConflictsUrl,
  SHOW_ON_PLAN_MIN_ZOOM_PERCENT,
  type FieldConflictView,
  type FieldConflictsView,
} from '../../lib/field-conflicts/types';
import type { MessageKey } from '../../server/messages/catalog';
import type { PlanCanvasHandle } from '../plan/controller';

export type ConflictsLoad = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; view: FieldConflictsView };

export type ConflictsState = {
  load: ConflictsLoad;
  /** The conflict last shown on the plan (its pin is marked). */
  shownId: string | null;
  /** The conflict a Mark resolved is being sent for. */
  busyId: string | null;
  error: { id: string; message: MessageKey } | null;
};

export type ConflictsUi = {
  get(): ConflictsState;
  update(patch: Partial<ConflictsState>): void;
  subscribe(listener: () => void): () => void;
};

export function createConflictsUi(): ConflictsUi {
  let state: ConflictsState = { load: { kind: 'loading' }, shownId: null, busyId: null, error: null };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    update(patch) {
      state = { ...state, ...patch };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const useConflictsUi = (ui: ConflictsUi): ConflictsState => useSyncExternalStore(ui.subscribe, ui.get, ui.get);

/** The conflict whose pin is marked on the plan, while it is still listed. */
export function shownOf(s: ConflictsState): FieldConflictView | null {
  if (s.load.kind !== 'ready' || s.shownId === null) return null;
  return s.load.view.conflicts.find((c) => c.id === s.shownId) ?? null;
}

export type Fetch = typeof fetch;

/** Reads the list; a failed read after a good one keeps the list shown. */
export async function loadConflicts(ui: ConflictsUi, projectId: string, fetchImpl: Fetch = fetch): Promise<void> {
  if (ui.get().load.kind !== 'ready') ui.update({ load: { kind: 'loading' } });
  try {
    const res = await fetchImpl(fieldConflictsUrl(projectId), { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`field_conflicts_${res.status}`);
    ui.update({ load: { kind: 'ready', view: (await res.json()) as FieldConflictsView } });
  } catch {
    if (ui.get().load.kind !== 'ready') ui.update({ load: { kind: 'failed' } });
  }
}

/** Mark resolved: on success the conflict leaves the list at once and the list is read again. */
export async function resolveConflict(
  ui: ConflictsUi,
  projectId: string,
  id: string,
  fetchImpl: Fetch = fetch,
): Promise<boolean> {
  ui.update({ busyId: id, error: null });
  let message: MessageKey = 'office.field_conflicts.resolve_failed';
  try {
    const res = await fetchImpl(`${fieldConflictsUrl(projectId)}/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { accept: 'application/json' },
    });
    if (res.ok) {
      const s = ui.get();
      ui.update({
        busyId: null,
        shownId: s.shownId === id ? null : s.shownId,
        ...(s.load.kind === 'ready'
          ? {
              load: {
                kind: 'ready',
                view: {
                  ...s.load.view,
                  conflicts: s.load.view.conflicts.filter((c) => c.id !== id),
                  // EZD-1412: an action made on an older version leaves the same way.
                  ...(s.load.view.stale === undefined
                    ? {}
                    : { stale: s.load.view.stale.filter((a) => a.id !== id) }),
                },
              },
            }
          : {}),
      });
      await loadConflicts(ui, projectId, fetchImpl);
      return true;
    }
    const json = (await res.json().catch(() => null)) as { error?: { message_key?: string } } | null;
    if (json?.error?.message_key !== undefined) message = json.error.message_key as MessageKey;
  } catch {
    /* the default message */
  }
  ui.update({ busyId: null, error: { id, message } });
  return false;
}

type ShowHandle = Pick<PlanCanvasHandle, 'getZoomPercent' | 'setZoomPercent' | 'getView' | 'setView' | 'getViewCenter'>;

/**
 * "Show on plan" (Settled "The list"): zooms to at least 400% (a closer zoom is kept, EZD-310 precedent) and centres
 * the pin's xy (model inches) in the plan.
 */
export function showOnPlan(handle: ShowHandle, xy: { x: number; y: number }): void {
  if (handle.getZoomPercent() < SHOW_ON_PLAN_MIN_ZOOM_PERCENT) handle.setZoomPercent(SHOW_ON_PLAN_MIN_ZOOM_PERCENT);
  const centre = handle.getViewCenter();
  if (centre === null) return;
  const v = handle.getView();
  handle.setView({ x: v.x + (xy.x - centre.x), y: v.y + (xy.y - centre.y), ppi: v.ppi });
}
