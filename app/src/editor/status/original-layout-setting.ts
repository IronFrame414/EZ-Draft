// EZD-3038b (decision row 2, Josh 2026-12-19; AC-EZD-3038b-1, -2): the editor's Original layout step, without React.
// It starts from the state the model load answers; Set and Reopen go to the server (EZD-3038a's route, which freezes
// the version) and the state changes only on its answer. The status of the next object drawn reads from here:
// existing until the original layout is set and while it is reopened, new once it is set.
import type { ObjectStatus } from '@ezdraft/geometry';
import {
  originalLayoutNewStatus,
  type OriginalLayout,
  type OriginalLayoutAction,
  type OriginalLayoutAnswer,
} from '../../lib/plan/original-layout';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { MessageKey } from '../../server/messages/catalog';

export type OriginalLayoutView = Readonly<{
  layout: OriginalLayout;
  canEdit: boolean;
  // A Set or Reopen waiting for the server.
  busy: boolean;
  // The last Set or Reopen's failure, cleared by the next one.
  error: MessageKey | null;
}>;

export type OriginalLayoutSetting = {
  get(): OriginalLayoutView;
  set(): Promise<boolean>;
  reopen(): Promise<boolean>;
  newObjectStatus(): ObjectStatus;
  subscribe(listener: () => void): () => void;
  dispose(): void;
};

const KNOWN_ERRORS: ReadonlySet<string> = new Set([
  'error.original_layout_set',
  'error.original_layout_not_set',
  'error.not_authorized',
]);

export function createOriginalLayoutSetting(o: {
  layout: OriginalLayout;
  canEdit: boolean;
  post: (action: OriginalLayoutAction) => Promise<OriginalLayoutAnswer>;
  // As the Send dialog: Set freezes the saved working copy, so the outbox is saved first; false when edits are still
  // unsaved after it (nothing is set). Missing: nothing to save.
  flush?: () => Promise<boolean>;
}): OriginalLayoutSetting {
  const listeners = new Set<() => void>();
  let view: OriginalLayoutView = Object.freeze({
    layout: o.layout,
    canEdit: o.canEdit,
    busy: false,
    error: null,
  });
  let disposed = false;
  const change = (next: Partial<OriginalLayoutView>) => {
    view = Object.freeze({ ...view, ...next });
    for (const l of [...listeners]) l();
  };

  const run = async (action: OriginalLayoutAction): Promise<boolean> => {
    if (disposed || !view.canEdit || view.busy) return false;
    change({ busy: true, error: null });
    if (action === 'set' && o.flush !== undefined) {
      const saved = await o.flush().catch(() => false);
      if (disposed) return false;
      if (!saved) {
        change({ busy: false, error: 'office.original_layout.unsaved' });
        return false;
      }
    }
    const answer = await o.post(action).catch((): OriginalLayoutAnswer => ({ ok: false, messageKey: null }));
    if (disposed) return false;
    if (answer.ok) {
      change({ busy: false, layout: answer.state });
      return true;
    }
    const key = answer.messageKey !== null && KNOWN_ERRORS.has(answer.messageKey)
      ? (answer.messageKey as MessageKey)
      : 'office.original_layout.failed';
    change({ busy: false, error: key });
    return false;
  };

  return {
    get: () => view,
    set: () => run('set'),
    reopen: () => run('reopen'),
    newObjectStatus: () => originalLayoutNewStatus(view.layout),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

// The status bar's button text for each action.
export const ORIGINAL_ACTION_LABEL: Readonly<Record<OriginalLayoutAction, MessageKey>> = {
  set: 'office.original_layout.set',
  reopen: 'office.original_layout.reopen',
};

// The question each action asks first, in the style of the Send dialog (vault/build/assumptions/EZD-3038b.md).
export const ORIGINAL_ACTION_CONFIRM: Readonly<Record<OriginalLayoutAction, ConfirmOptions>> = {
  set: {
    title: 'office.original_layout.set_title',
    message: 'office.original_layout.set_message',
    confirmLabel: 'office.original_layout.set',
    tone: 'primary',
  },
  reopen: {
    title: 'office.original_layout.reopen_title',
    message: 'office.original_layout.reopen_message',
    confirmLabel: 'office.original_layout.reopen',
    tone: 'primary',
  },
};

// The status bar's press: ask first; Cancel (or closing the dialog) leaves the state as it is.
export async function confirmOriginalLayout(
  setting: OriginalLayoutSetting,
  confirm: (options: ConfirmOptions) => Promise<ConfirmChoice>,
  action: OriginalLayoutAction,
): Promise<boolean> {
  const view = setting.get();
  if (!view.canEdit || view.busy) return false;
  const choice = await confirm(ORIGINAL_ACTION_CONFIRM[action]);
  if (choice !== 'confirm') return false;
  return action === 'set' ? setting.set() : setting.reopen();
}
