// EZD-214 (S03 Controls — status bar "View"; S03 Decisions; 03 Q-0664 "View default"; 05 Q-0664 "Views and
// permissions"; Q-0667; Q-0670; 09m Phase switch): the editor's phase view and Phase eyes, without React. The view
// starts from the project's saved phase_default; the eyes belong to the device session and reset to the view's
// defaults on each View switch. An editor's View choice is saved, one save at a time, newest wins, held while
// offline (Q-0670 (a)); a failed online save shows "Changes not saved" with Retry (Q-0670 (b)). A view-only user's
// switch changes the display only.
// EZD-3037a (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan"; audit reversal 5;
// AC-EZD-3037a-2): the stored view no longer decides what is drawn and the Phase eyes are gone; it is now only what
// new work is drawn as (`newObjectStatus`), saved as before, until EZD-3038 replaces it with the original layout step.
// Every status is shown by this filter; the Demo layer's eye (layer-setting.ts) hides demo objects.
import type { ObjectStatus } from '@ezdraft/geometry';
import { createOnlineSource, type OnlineSource } from '../../lib/network/online';
import {
  isPhaseView,
  newObjectStatus,
  type PhaseFilter,
  type PhaseView,
} from '../../lib/plan/phase-view';

export type PhaseState = Readonly<{ view: PhaseView }>;

export type PhaseSetting = PhaseFilter & {
  get(): PhaseState;
  setView(view: PhaseView): void;
  newObjectStatus(): ObjectStatus;
  subscribe(listener: () => void): () => void;
  failed(): boolean;
  retry(): void;
  dispose(): void;
};

export function createPhaseSetting(o: {
  view: PhaseView;
  canEdit: boolean;
  save: (view: PhaseView) => Promise<boolean>;
  online?: OnlineSource;
}): PhaseSetting {
  const online = o.online ?? createOnlineSource();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  let state: PhaseState = Object.freeze({ view: o.view });
  let version = 0;
  let held: PhaseView | null = null;
  let inFlight = false;
  let isFailed = false;
  let disposed = false;

  const send = () => {
    if (disposed || inFlight || held === null || !online.getSnapshot()) return;
    const value = held;
    held = null;
    inFlight = true;
    if (isFailed) {
      isFailed = false;
      notify();
    }
    o.save(value)
      .then(
        (ok) => ok === true,
        () => false,
      )
      .then((ok) => {
        inFlight = false;
        if (disposed) return;
        if (ok) {
          send();
          return;
        }
        if (held === null) held = value;
        if (online.getSnapshot()) {
          isFailed = true;
          notify();
        }
      });
  };

  const unsubscribeOnline = o.canEdit
    ? online.subscribe(() => {
        if (!isFailed && online.getSnapshot()) send();
      })
    : () => {};

  const change = (next: PhaseState) => {
    state = Object.freeze(next);
    version += 1;
    notify();
  };

  return {
    get: () => state,
    version: () => version,
    shown: () => true,
    newObjectStatus: () => newObjectStatus(state.view),
    setView(view) {
      if (disposed || !isPhaseView(view) || view === state.view) return;
      change({ view });
      if (!o.canEdit) return;
      held = view;
      send();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    failed: () => isFailed,
    retry() {
      if (isFailed) send();
    },
    dispose() {
      disposed = true;
      held = null;
      unsubscribeOnline();
    },
  };
}
