// EZD-1914 (editor plan 5.2): the code check's wiring on the editor page, moved unchanged out of ProjectEditor.
// EZD-612 (S03 Check; S06 Check, Check status pill; 04 Tool rail "Check | Shift+C"): the code check on a loaded
// editor. It flushes unsaved edits first, so the check reads what is on screen. The company's Check key runs it, and
// Go to (S03 "click a warning to zoom to the object") selects the object and zooms to it; a hidden phase is shown.
import { useCallback, type ReactNode } from 'react';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { EditorSession } from '../editor-session';
import type { EditorControllers } from '../session/create-controllers';
import type { FeaturePage } from '../shared/feature-page';
import { lazyPart } from '../shared/lazy-part';
import { useCommandKey } from '../shared/use-command-key';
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
    (id: string) => {
      if (plan === null) return;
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
      selection?.select([id]);
      if (switched) requestAnimationFrame(() => plan.handle.showObject(id));
      else plan.handle.showObject(id);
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
  const parts =
    ready && (codeCheck.canRun || codeCheck.run !== null) ? (
      <>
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
