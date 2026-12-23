// EZD-1914 (editor plan 5.2): the code check's wiring on the editor page, moved unchanged out of ProjectEditor.
// EZD-612 (S03 Check; S06 Check, Check status pill; 04 Tool rail "Check | Shift+C"): the code check on a loaded
// editor. It flushes unsaved edits first, so the check reads what is on screen. The company's Check key runs it, and
// Go to (S03 "click a warning to zoom to the object") selects the object and zooms to it; a hidden phase is shown.
import { useCallback, useMemo, type ReactNode } from 'react';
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
import { codeAsk } from './check-status';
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

// EZD-3120: frames Go to keeps trying to select an object not yet in the selection's index (about one second).
const SELECT_TRIES = 60;

export type EditorCheckDeps = {
  readonly projectId: string;
  readonly ready: boolean;
  readonly session: EditorSession | null;
  readonly bindings: ShortcutBindings;
  readonly plan: EditorControllers['plan'] | null;
  readonly layers: EditorControllers['layers'] | null;
  readonly selection: EditorControllers['selection'] | null;
  /** EZD-1008: the editor page, whose Plan tab Go to opens from another tab (3D). */
  readonly page?: Pick<FeaturePage, 'view' | 'viewPressed'>;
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
  const goToObject = useCallback(
    (id: string, ask?: { ruleId: string; need: string | null }) => {
      if (plan === null) return;
      // EZD-3120: a Needs a value result asks the inspector's Code section to open at its field (check-status.ts
      // codeAsk); any other Go to drops an ask not yet taken.
      codeAsk.set(ask === undefined ? null : { objectId: id, ruleId: ask.ruleId, need: ask.need });
      const status = (
        session?.store.getState().objects.get(id)?.data as { status?: string } | undefined
      )?.status;
      if (layers !== null && status !== undefined) {
        const eyes = layers.eyes() as Record<string, boolean>;
        if (eyes[status] === false) layers.setEye(status as never, true);
      }
      // EZD-1008 (vault/build/assumptions/EZD-1008.md Settled "Check results on 3D"): from another tab, Plan opens
      // with the object selected, and shown once Plan draws (as the 3D inspector's Edit in plan, EZD-1007).
      const switched = page !== undefined && page.view.get() !== 'plan';
      if (switched) {
        page.viewPressed.notify('plan');
        page.view.set('plan');
      }
      // EZD-3120: Show before select. Show turns on the eye of a phase the view hides (EZD-214), which puts the object
      // in the selection's index; selecting first missed a New object under the Existing view until a second Go to.
      // From another tab Plan shows it again once drawn.
      // A wall-hosted device the view hid joins the index only once its pick place is worked out (a module the index
      // loads on first need, EZD-3013), so the select is tried again on the next frames until it holds, for about a
      // second at most.
      plan.handle.showObject(id);
      const want = id.toLowerCase();
      const select = (tries: number) => {
        if (selection === null) return;
        selection.select([id]);
        if (tries > 0 && !selection.getUi().ids.some((x) => x.toLowerCase() === want))
          requestAnimationFrame(() => select(tries - 1));
      };
      select(SELECT_TRIES);
      if (switched) requestAnimationFrame(() => plan.handle.showObject(id));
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
