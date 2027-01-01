// EZD-2227 (CLAUDE.md rule 11): the Versions feature's slot parts (editor/features/versions.tsx), drawn here with
// their props so they load with the Versions tab's module (lazy/versions) and the editor's first download carries
// only when each slot shows. The parts and their props are as the feature gave them (EZD-122, EZD-123, EZD-139,
// EZD-3092).
import type { ReactElement } from 'react';
import type { EditorFeatureContext } from '../features/types';
import type { CleanupChoices, VersionActionKit, VersionsOwn } from '../features/versions';
import { revertVersion, saveCleanupChoices, snapshotVersion } from './version-actions';
import { CleanupSheet } from './CleanupSheet';
import { DiffLayer, VersionInspector, VersionsPanel, VersionsStatus } from './VersionsPanel';

const CLEANUP_AGE_DEFAULT = 30;

const noop = () => {};

export type VersionSlotProps = {
  readonly slot: 'cleanup' | 'panel' | 'inspector' | 'diff' | 'status';
  readonly own: VersionsOwn;
  readonly ctx: EditorFeatureContext;
  /** Whether this editor holds the lock (features/lock.tsx holdsLock), for Save choices and Revert. */
  readonly holdsLock?: boolean;
};

export function VersionSlot({ slot, own, ctx, holdsLock = false }: VersionSlotProps): ReactElement | null {
  const ready = ctx.ready;
  if (ready === undefined) return null;
  const { versionView, view } = own;
  const viewing = view.viewing;
  switch (slot) {
    case 'cleanup':
      return own.cleanup === null ? null : (
        <CleanupSheet
          rows={own.cleanup.rows}
          graceDays={own.cleanup.graceDays}
          ageDays={own.cleanup.ageDays}
          canSave={holdsLock}
          saving={own.cleanupSaving}
          error={own.cleanupError}
          onSave={(choices) => void own.saveCleanup(choices)}
          onLater={own.closeCleanup}
        />
      );
    case 'panel': {
      if (versionView === null) return null;
      const cleanupAge = ready.session.defaults.get()['version_cleanup_age'];
      return (
        <VersionsPanel
          rows={own.rows}
          failed={own.failed}
          openFailed={view.failed}
          viewingId={viewing?.id ?? null}
          openingId={view.opening}
          cleanupAgeDays={typeof cleanupAge === 'number' ? cleanupAge : CLEANUP_AGE_DEFAULT}
          onOpen={(row) => void versionView.open(row)}
          onBack={versionView.back}
          historyHref={`/projects/${encodeURIComponent(ctx.projectId)}/history`}
          compare={view.diff}
          objects={view.objects}
          working={view.working}
          plan={{ handle: ready.controllers.plan.handle, floors: ready.controllers.floors }}
        />
      );
    }
    case 'inspector':
      return viewing === null ? null : (
        <VersionInspector
          row={own.rows?.find((r) => r.id === viewing.id) ?? viewing}
          rows={own.rows ?? []}
          canEditModel={ready.canEditModel}
          canRevert={holdsLock}
          onName={own.nameSnapshot}
          onRevert={() => void own.revert()}
          reverting={own.reverting}
          error={own.error?.id === viewing.id ? own.error.text : null}
        />
      );
    case 'diff':
      return versionView === null || viewing === null ? null : (
        <DiffLayer view={versionView} handle={ready.controllers.plan.handle} floors={ready.controllers.floors} />
      );
    case 'status':
      return (
        <VersionsStatus
          rows={own.rows}
          viewing={viewing}
          onBack={versionView?.back ?? noop}
          diff={view.diff}
          showChanges={view.showChanges}
          onShowChanges={versionView?.setShowChanges ?? noop}
        />
      );
  }
}

// EZD-123: the cleanup sheet's Save choices; the sheet closes and the list is read again once saved.
export async function saveCleanupIn(k: VersionActionKit, choices: CleanupChoices): Promise<void> {
  if (k.session === null || k.cleanupSaving) return;
  k.setCleanupSaving(true);
  k.setCleanupError(null);
  const key = await saveCleanupChoices(k.projectId, { lockEpoch: k.session.model.lockEpoch, ...choices });
  k.setCleanupSaving(false);
  if (key !== null) {
    k.setCleanupError(key);
    return;
  }
  k.setCleanupOpen(false);
  k.refresh();
}

// EZD-122 (Q-0700 03 "Revert"): the outbox drains, the route reverts, then the editor reopens with a new store.
export async function revertIn(k: VersionActionKit): Promise<void> {
  const { session, viewing } = k;
  if (session === null || viewing === null || k.reverting) return;
  k.setReverting(true);
  k.setVersionError(null);
  try {
    await k.sync?.flush();
  } catch {
    /* the save-failed banner says it; the route refuses a stale generation */
  }
  // The row as the list has it now (a name given since it was opened included).
  const current = k.rows?.find((row) => row.id === viewing.id) ?? viewing;
  const r = await revertVersion(k.projectId, current, session.model.lockEpoch, k.t);
  k.setReverting(false);
  if (!r.ok) {
    k.setVersionError({ id: viewing.id, key: r.key });
    return;
  }
  k.ownRevert.current = r.id;
  k.reopen();
}

// Name snapshot: the refusal's code, or null once named (the list is read again).
export async function nameSnapshotIn(k: VersionActionKit, name: string): Promise<string | null> {
  const { viewing } = k;
  if (viewing === null) return 'no_version';
  const r = await snapshotVersion(k.projectId, viewing.id, name);
  if (!r.ok) {
    k.setVersionError({ id: viewing.id, key: r.key });
    return r.code;
  }
  k.setVersionError(null);
  k.refresh();
  return null;
}
