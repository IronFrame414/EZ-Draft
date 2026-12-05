'use client';
// EZD-911 (S11 Layout "Inspector: Reference version; Current vs Compared selects; change summary; Changes list;
// Keep / Accept buttons; Send markup back; Export markup"; S11 States "Permission denied ... no Export hides Export
// markup"; vault/build/assumptions/EZD-911.md Open "Where Send markup back sits"): what reference mode puts in the
// inspector's place. It lives in the reference module, so the editor's first load carries one call and none of the
// choosing (11 Budgets editor download). With a second ready version to compare it is the diff view (EZD-909b), which
// holds Send markup back for the Current select's version when the viewer has Export; with one version and Export it
// is Send markup back alone, for the drawn version; with one version and no Export the plan keeps its own inspector.
import { useSyncExternalStore, type ReactElement } from 'react';
import type { ModelStore } from '../../editor/model/model-store';
import type { DiffStore } from './diff';
import type { MarkupStore } from './markup-store';
import { ReferenceDiff } from './ReferenceDiff';
import type { ReferenceListing } from './ReferencePart';
import type { ReferenceView } from './reference-view';
import { SendMarkupBack } from './SendMarkupBack';

/**
 * EZD-909b: the drawn reference (its current ready version) has another ready version to compare with. Only then
 * does the diff view take the inspector place.
 */
export function hasVersionsToCompare(l: ReferenceListing | null): boolean {
  if (l === null) return false;
  const drawn = l.references.find((r) => r.status === 'ready' && r.isCurrent !== false);
  if (!drawn) return false;
  const ref = drawn.referenceId ?? drawn.id;
  return (
    l.references.filter((r) => r.status === 'ready' && (r.referenceId ?? r.id) === ref).length >= 2
  );
}

export type ReferenceInspectorInput = {
  projectId: string;
  listing: ReferenceListing | null;
  view: ReferenceView;
  diff: DiffStore;
  // The model (the diff view's affected objects).
  store?: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  markup: MarkupStore | null;
  canManageDefaults?: boolean;
  // The viewer holds Upload references (Keep / Accept).
  canAlign?: boolean;
  // The viewer holds Export (Send markup back and Export markup).
  canExport?: boolean;
  onDecided?: () => void;
};

/** Send markup back alone, for the version the plan draws (nothing until the drawing names it). */
export function LoneSendMarkupBack(props: {
  projectId: string;
  view: ReferenceView;
  markup: MarkupStore | null;
}): ReactElement | null {
  const { view } = props;
  const id = useSyncExternalStore(
    view.subscribe,
    () => view.get().referenceId,
    () => view.get().referenceId,
  );
  const revLabel = useSyncExternalStore(
    view.subscribe,
    () => view.get().revLabel,
    () => view.get().revLabel,
  );
  if (id === null) return null;
  return (
    <SendMarkupBack
      projectId={props.projectId}
      versionId={id}
      revLabel={revLabel}
      markup={props.markup}
    />
  );
}

/** The inspector of reference mode, or null where the plan keeps its own. */
export function referenceInspector(o: ReferenceInspectorInput): ReactElement | null {
  const canExport = o.canExport === true;
  if (hasVersionsToCompare(o.listing)) {
    return (
      <ReferenceDiff
        projectId={o.projectId}
        view={o.view}
        store={o.diff}
        model={o.store ?? null}
        markup={o.markup}
        canManageDefaults={o.canManageDefaults === true}
        canDecide={o.canAlign === true}
        onDecided={o.onDecided}
        canExport={canExport}
      />
    );
  }
  return canExport ? (
    <LoneSendMarkupBack projectId={o.projectId} view={o.view} markup={o.markup} />
  ) : null;
}
