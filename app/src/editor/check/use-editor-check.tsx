// EZD-1914 (editor plan 5.2): the code check's wiring on the editor page, moved unchanged out of ProjectEditor.
// EZD-612 (S03 Check; S06 Check, Check status pill; 04 Tool rail "Check | Shift+C"): the code check on a loaded
// editor. It flushes unsaved edits first, so the check reads what is on screen. The company's Check key runs it, and
// Go to (S03 "click a warning to zoom to the object") selects the object and zooms to it; a hidden phase is shown.
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { EditorSession } from '../editor-session';
import type { EditorControllers } from '../session/create-controllers';
import type { FeaturePage } from '../shared/feature-page';
import { lazyPart } from '../shared/lazy-part';
import { useCommandKey } from '../shared/use-command-key';
import { useStoreValue } from '../shared/use-store-value';
import { CheckPill } from './CheckPill';
import { useCodeCheck } from './use-code-check';

// EZD-612 (11 Budgets): the code check list loads when it is first opened.
// EZD-641: its scope of work match lines load with it (screen "check-panel").
const checkPanelModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/check-panel.messages'),
    import('./CheckResultsPanel'),
  ),
);

const LazyCheckPanel = lazyPart(checkPanelModule, 'CheckResultsPanel');

// EZD-3116: the check markers on Plan load with the list's words (screen "check-panel"), once a run shown has a
// failing result.
const checkMarkersModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/check-panel.messages'),
    import('../plan/CheckMarkers'),
  ),
);

const LazyCheckMarkers = lazyPart(checkMarkersModule, 'CheckMarkers');

// EZD-2227: Go to's steps, loaded on the first Go to.
const goToModule = lazyModule(() => import('./check-go-to'));

export type EditorCheckDeps = {
  readonly projectId: string;
  readonly ready: boolean;
  readonly session: EditorSession | null;
  readonly bindings: ShortcutBindings;
  readonly plan: EditorControllers['plan'] | null;
  readonly layers: EditorControllers['layers'] | null;
  readonly selection: EditorControllers['selection'] | null;
  /** EZD-1008: the editor page, whose Plan tab Go to opens from another tab (3D). */
  readonly page?: Pick<FeaturePage, 'view' | 'viewPressed'> &
    Partial<Pick<FeaturePage, 'checkResults'>>;
};

export type EditorCheck = {
  /** The Check pill and, while open, the results list; null while the check is not shown. */
  readonly parts: ReactNode;
  /** The Check key and the rail's Check are on. */
  readonly keyOn: boolean;
  readonly runCheck: () => void;
};

export function useEditorCheck({
  projectId,
  ready,
  session,
  bindings,
  plan,
  layers,
  selection,
  page,
}: EditorCheckDeps): EditorCheck {
  const sync = session?.sync ?? null;
  const flushEdits = useCallback(async () => {
    await sync?.flush();
  }, [sync]);
  const codeCheck = useCodeCheck({
    projectId,
    enabled: ready,
    store: session?.store ?? null,
    flush: flushEdits,
  });
  const runCheck = codeCheck.runCheck;
  const keyOn = ready && codeCheck.canRun;
  // EZD-1616: through the shared key listener (shared/use-command-key.ts).
  useCommandKey(bindings, 'check', keyOn && runCheck);
  // EZD-2227 (CLAUDE.md rule 11): Go to's steps load on the first Go to (check-go-to.ts), from the list or a marker,
  // both lazy themselves; the press waits for them, so it is kept.
  const goToObject = useCallback(
    (id: string, ask?: { ruleId: string; need: string | null }) => {
      if (plan === null) return;
      void goToModule.load().then(
        (m) => m.goToObject({ plan, session, layers, selection, page }, id, ask),
        () => {},
      );
    },
    [plan, session, layers, selection, page],
  );
  const checkObjectName = useCallback(
    (id: string): string | null => {
      const o = session?.store.getState().objects.get(id);
      if (o === undefined) return null;
      const a = (o.data as { attributes?: { name?: unknown; kind?: unknown } }).attributes;
      if (typeof a?.name === 'string' && a.name !== '') return a.name;
      const kind = typeof a?.kind === 'string' ? a.kind : o.type;
      const words = kind.replace(/_/g, ' ');
      return words.charAt(0).toUpperCase() + words.slice(1);
    },
    [session],
  );
  // EZD-3116 (AC-EZD-3116-1, -2): the markers follow the run the list shows; on Plan only (the parts also show over
  // the other tabs).
  const results = codeCheck.run?.results;
  const anyFail = useMemo(() => results?.some((r) => r.status === 'fail') === true, [results]);
  // EZD-3117 (AC-EZD-3117-1 to -3): the same run's results for the Elevation and 3D markers (their lazy parts work
  // out the marked objects); a new run replaces them, and no run shown clears them.
  const checkResults = page?.checkResults;
  useEffect(() => {
    checkResults?.set(results ?? null);
  }, [checkResults, results]);
  const onPlan = useStoreValue(page?.view, (v) => v.get() === 'plan', true);
  const markers =
    anyFail && onPlan && plan !== null && session !== null && results !== undefined ? (
      <LazyCheckMarkers
        results={results}
        store={session.store}
        handle={plan.handle}
        objectName={checkObjectName}
      />
    ) : null;
  const parts =
    ready && (codeCheck.canRun || codeCheck.run !== null) ? (
      <>
        {markers}
        <CheckPill
          run={codeCheck.run}
          changedSinceRun={codeCheck.changedSinceRun}
          onOpen={codeCheck.show}
        />
        {codeCheck.open ? (
          <LazyCheckPanel
            status={codeCheck.status}
            run={codeCheck.run}
            changedSinceRun={codeCheck.changedSinceRun}
            canRun={codeCheck.canRun}
            canAccept={codeCheck.canAccept}
            objectName={checkObjectName}
            onGoTo={goToObject}
            onRun={codeCheck.runCheck}
            onAccept={codeCheck.accept}
            onClose={codeCheck.close}
          />
        ) : null}
      </>
    ) : null;
  return { parts, keyOn, runCheck };
}
