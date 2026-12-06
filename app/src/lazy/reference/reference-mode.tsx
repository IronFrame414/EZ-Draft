'use client';
// EZD-922a (CLAUDE.md rule 11 "every route has a download budget"; editor route 500,000 compressed bytes, EZD-120c B11):
// what the editor's reference hook (editor/plan/ReferenceDrawing.tsx) builds once the module is in, moved here so it
// loads with the module and not with the editor. Unchanged in behaviour:
// - EZD-904/907/909b: the mode's view state, markup store and diff store, made once per module and project.
// - EZD-901b: the part (the drawing, its state row) while a reference is ready or converting; EZD-922a: also while
//   reference mode is open with nothing drawn, for the canvas card (ReferencePart.tsx, ReferenceEmpty.tsx).
// - EZD-901b/904/903/922a: the status bar items (Units and loading; File, Layers, Aligned and Not drawn in the mode).
// - EZD-904/903/907/906: the reference panel in the left panel's place while the mode is on and a reference is drawn.
// - EZD-907/909b: the markup layer and the change tags over the plan, given the viewer's edit lock.
// - EZD-909b/911: the inspector's place (the diff view, Send markup back alone, or the plan's own inspector).
import type { ReactElement } from 'react';
import type { FloorChoice } from '../../editor/floors/floors';
import type { ModelStore } from '../../editor/model/model-store';
import type { PlanController } from '../../editor/plan/controller';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { createDiffStore, type DiffStore } from './diff';
import { createMarkupStore, type MarkupStore } from './markup-store';
import { MarkupLayer, type MarkupLock } from './MarkupLayer';
import { DiffTags } from './ReferenceDiff';
import { referenceInspector } from './ReferenceInspector';
import { ReferencePanel } from './ReferencePanel';
import { ReferencePart, type ReferenceListing, type ReferencePartPlan } from './ReferencePart';
import { ReferenceStatusItems } from './ReferenceStatusItems';
import { createReferenceView, type ReferenceView } from './reference-view';

export type ReferenceModePlan = ReferencePartPlan &
  Pick<
    PlanController,
    'referenceStats' | 'pickPoint' | 'pickPress' | 'handle' | 'onPlanClick' | 'referenceEntityAt'
  >;

export type ReferenceStores = { view: ReferenceView; markup: MarkupStore; diff: DiffStore };

/** The mode's view state, markup store and diff store (made once the module is in). */
export function referenceStores(projectId: string): ReferenceStores {
  return {
    view: createReferenceView(),
    markup: createMarkupStore(projectId),
    diff: createDiffStore(),
  };
}

export type ReferenceModeInput = {
  projectId: string;
  plan: ReferenceModePlan;
  listing: ReferenceListing;
  status: ReferenceStatusStore;
  stores: ReferenceStores;
  // Reference mode is open (with or without a reference); a ready reference is drawn.
  open: boolean;
  drawn: boolean;
  // Reads the list again (a conversion ended, an upload queued, a Keep or Accept saved).
  refresh: () => void;
  devHooks: boolean;
  store?: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  canAlign?: boolean;
  canManageDefaults?: boolean;
  canExport?: boolean;
  floors?: FloorChoice | null;
  convert?: boolean | null;
};

export type ReferenceModeParts = {
  part: ReactElement | null;
  statusItems: ReactElement | null;
  panel: ReactElement | null;
  markupLayer: ((lock: MarkupLock) => ReactElement) | null;
  inspector: ReactElement | null;
};

export function referenceMode(o: ReferenceModeInput): ReferenceModeParts {
  const { projectId, plan, listing, status, open, refresh } = o;
  const { view, markup, diff } = o.stores;
  // The panel, markup and inspector only while a reference is drawn.
  const mode = open && o.drawn;
  const shown =
    open || listing.converting.length > 0 || listing.references.some((r) => r.status === 'ready');
  const store = o.store ?? null;
  const align =
    o.canAlign === true ? { projectId, plan, floors: o.floors ?? null } : null;
  return {
    part: shown ? (
      <ReferencePart
        projectId={projectId}
        listing={listing}
        plan={plan}
        status={status}
        devHooks={o.devHooks}
        onConverted={refresh}
        view={view}
        onUnits={markup.setUnits}
        open={open}
        canUpload={o.canAlign}
      />
    ) : null,
    statusItems: <ReferenceStatusItems status={status} {...(mode ? { view, listing } : {})} />,
    panel: mode ? (
      <ReferencePanel
        view={view}
        store={store}
        align={align}
        projectId={projectId}
        markup={markup}
        convert={o.convert}
      />
    ) : null,
    markupLayer: mode
      ? (lock) => (
          <>
            <MarkupLayer store={markup} view={view} plan={plan} lock={lock} convert={o.convert} />
            <DiffTags store={diff} view={view} plan={plan} />
          </>
        )
      : null,
    inspector: mode
      ? referenceInspector({ ...o, store, listing, view, diff, markup, onDecided: refresh })
      : null,
  };
}
