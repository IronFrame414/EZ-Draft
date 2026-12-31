// EZD-122 (S20 "Version row: opens the version read-only on the canvas"; S20 Decisions 4; AC-EZD-122-3, -10): the
// version open read-only on the canvas. Opening reads the version's migrated objects and points the routed store
// (EZD-5605) at a copy of them that takes no edits; the editor then shows its EZD-225 read-only state (no edit paths,
// paused rail). Back to working copy points the routed store at the model store again. Every listener of the routed
// store is told once, with every id whose value differs between the two.
// EZD-139 (Q-0220; Q-0700 05; Q-0703; AC-EZD-139-1 to -3): while a version is open, its diff against the working copy
// (version-diff.ts), read again when the working copy changes, and the Show changes switch, on by default.
// EZD-3092 (AC-EZD-3092-1 to -3): the diff is the version compare (added, removed, moved and changed), and the state
// carries the working copy too, so added and moved items can be drawn and named from it.
import { fetchVersion, type VersionRow } from '../../lib/versions/versions';
import type { ModelState, ModelStore } from '../model/model-store';
import type { RoutedStore } from '../model/routed-store';
import type { VersionCompare } from './version-diff';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';

// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the compare of a version with the working copy
// loads with the Versions tab's module (lazy/versions), fetched beside the version itself, so the editor's first
// download does not carry it. With the tab's messages, as editor/features/versions.tsx loads it (one module, one chunk).
const versionsCode = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/versions-panel.messages'),
    import('../../lazy/versions'),
  ),
);
import { createListeners } from '../shared/value-store';

type VersionsCode = NonNullable<ReturnType<typeof versionsCode.peek>>;

export type VersionViewState = {
  viewing: VersionRow | null;
  // The row being read, before it shows.
  opening: string | null;
  failed: boolean;
  // EZD-139: the open version's objects and its diff against the working copy; null when none is open.
  objects: ModelState['objects'] | null;
  diff: VersionCompare | null;
  // EZD-3092: the working copy the diff was read against; null when none is open.
  working: ModelState['objects'] | null;
  showChanges: boolean;
};

export type VersionView = {
  getState(): VersionViewState;
  subscribe(l: () => void): () => void;
  open(row: VersionRow): Promise<void>;
  back(): void;
  setShowChanges(on: boolean): void;
  dispose(): void;
};

const IDLE: VersionViewState = {
  viewing: null,
  opening: null,
  failed: false,
  objects: null,
  diff: null,
  working: null,
  showChanges: true,
};

export function createVersionView(o: {
  projectId: string;
  routed: RoutedStore;
  base: ModelStore;
  // Ends a half-drawn tool and clears the selection before the canvas changes.
  reset: () => void;
  fetchImpl?: typeof fetch;
}): VersionView {
  let state = IDLE;
  let disposed = false;
  let ask = 0;
  let unwatch: (() => void) | null = null;
  const listeners = createListeners();
  const set = (next: VersionViewState) => {
    state = next;
    listeners.notify();
  };
  // EZD-2227 (CLAUDE.md rule 11): the read-only copy and the routing load with the compare (version-open.ts); a
  // version shows only once that module is in, so Back finds it loaded.
  const route = (code: VersionsCode, target: ModelStore | null) => code.routeVersion(o, target);
  return {
    getState: () => state,
    subscribe(l) {
      return listeners.add(l);
    },
    async open(row) {
      const mine = ++ask;
      set({ ...state, opening: row.id, failed: false });
      const [r, code] = await Promise.all([
        fetchVersion(o.projectId, row.id, o.fetchImpl),
        versionsCode.load().catch(() => null),
      ]);
      if (disposed || mine !== ask) return;
      // A failed download of the compare shows as a failed open, as a failed read does.
      if (!r.ok || code === null) {
        set({ ...state, opening: null, failed: true });
        return;
      }
      const { compareVersions } = code;
      const objects = code.versionObjects(r.body.objects);
      route(code, code.readOnlyStore(objects, o.base.getState()));
      // The working copy can still change (a remote edit): the diff follows it.
      unwatch?.();
      let seen = o.base.getState().objects;
      unwatch = o.base.subscribe((s) => {
        if (s.objects === seen || state.objects === null) return;
        seen = s.objects;
        set({ ...state, diff: compareVersions(state.objects, seen), working: seen });
      });
      set({
        viewing: row,
        opening: null,
        failed: false,
        objects,
        diff: compareVersions(objects, seen),
        working: seen,
        showChanges: true,
      });
    },
    back() {
      ask++;
      unwatch?.();
      unwatch = null;
      const code = versionsCode.peek();
      if (state.viewing !== null && code) route(code, null);
      set(IDLE);
    },
    setShowChanges(on) {
      if (state.viewing === null || state.showChanges === on) return;
      set({ ...state, showChanges: on });
    },
    dispose() {
      disposed = true;
      unwatch?.();
      unwatch = null;
      listeners.clear();
    },
  };
}
