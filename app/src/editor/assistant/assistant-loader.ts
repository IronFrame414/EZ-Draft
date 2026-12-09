// EZD-5604b (11 Budgets; EZD-120c B11 editor route within 500,000 compressed bytes; vault/build/assumptions.md
// EZD-5604b): the Assistant session loads with the panel's lazy module when the rail button is first pressed. Until
// then the editor holds only this loader: the button reads `isOpen`, the panel reads `getSession`, the canvas reads
// `getPreview`. A failed download changes nothing; the next press tries again. No React.
// EZD-2078: `isLoading` is true from the first press until that download lands or fails, and the listeners are told
// at both ends, so the rail button can say it is busy (on the GitHub runner the download took over 5 s, CI run
// 48300327530).
import type { AssistantSession, AssistantSessionDeps } from './assistant-session';
import type { PreviewStore } from './preview-store';
import type { AssistantControls } from './controls';
import { createListeners } from '../shared/value-store';

export type AssistantLoader = {
  subscribe(listener: () => void): () => void;
  isOpen(): boolean;
  isLoading(): boolean;
  getSession(): AssistantSession | null;
  getPreview(): PreviewStore | null;
  getControls(): AssistantControls | null;
  toggle(): void;
  dispose(): void;
};

export type AssistantSessionModule = {
  createAssistantSession(deps: AssistantSessionDeps): AssistantSession;
};

export function createAssistantLoader(
  deps: AssistantSessionDeps,
  load: () => Promise<AssistantSessionModule>,
): AssistantLoader {
  let session: AssistantSession | null = null;
  let loading = false;
  let disposed = false;
  const listeners = createListeners();
  const notify = () => {
    listeners.notify();
  };
  return {
    subscribe(listener) {
      if (disposed) return () => {};
      return listeners.add(listener);
    },
    isOpen: () => session?.getUi().open ?? false,
    isLoading: () => loading,
    getSession: () => session,
    getPreview: () => session?.getPreview() ?? null,
    getControls: () => session?.getControls() ?? null,
    toggle() {
      if (disposed) return;
      if (session !== null) {
        session.toggle();
        return;
      }
      if (loading) return;
      loading = true;
      notify();
      load().then(
        (m) => {
          loading = false;
          if (disposed) return;
          const made = m.createAssistantSession(deps);
          session = made;
          made.subscribe(notify);
          made.setOpen(true);
          notify();
        },
        () => {
          loading = false;
          if (!disposed) notify();
        },
      );
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      session?.dispose();
      session = null;
    },
  };
}
