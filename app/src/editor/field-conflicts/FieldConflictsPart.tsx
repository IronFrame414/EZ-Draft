'use client';

// EZD-1414 (vault/build/assumptions/EZD-1414.md Settled "The list"): the Field conflicts list's parts by place, as the
// feature (editor/features/field-conflicts.tsx) draws them: the list in the left panel and the shown pin over the plan.
// The two share one state per editor page.
import { useEffect, type ReactElement } from 'react';
import type { EditorFeatureContext } from '../features/types';
import type { FeaturePage } from '../shared/feature-page';
import { createConflictsUi, loadConflicts, resolveConflict, showOnPlan, type ConflictsUi } from './conflicts-ui';
import { FieldConflictsMarker } from './FieldConflictsMarker';
import { FieldConflictsPanel } from './FieldConflictsPanel';

export type FieldConflictsPartName = 'panel' | 'canvas';

const uis = new WeakMap<FeaturePage, ConflictsUi>();

export function conflictsUiOf(page: FeaturePage): ConflictsUi {
  let ui = uis.get(page);
  if (ui === undefined) uis.set(page, (ui = createConflictsUi()));
  return ui;
}

export type FieldConflictsPartInput = {
  readonly part: FieldConflictsPartName;
  readonly ctx: EditorFeatureContext;
  readonly onClose: () => void;
};

export function FieldConflictsPart({ part, ctx, onClose }: FieldConflictsPartInput): ReactElement | null {
  const ready = ctx.ready;
  const page = ctx.page;
  const ui = page === undefined ? null : conflictsUiOf(page);
  const projectId = ctx.projectId;
  // The list is read each time the panel shows.
  useEffect(() => {
    if (part === 'panel' && ui !== null && ready !== undefined) void loadConflicts(ui, projectId);
  }, [part, ui, ready, projectId]);
  if (ready === undefined || ui === null) return null;

  const handle = ready.controllers.plan.handle;
  if (part === 'canvas') return <FieldConflictsMarker ui={ui} handle={handle} />;
  return (
    <FieldConflictsPanel
      ui={ui}
      onClose={() => {
        ui.update({ shownId: null });
        onClose();
      }}
      onRetry={() => void loadConflicts(ui, projectId)}
      onShow={(c) => {
        ui.update({ shownId: c.id });
        showOnPlan(handle, c.xy);
      }}
      onResolve={(c) => void resolveConflict(ui, projectId, c.id)}
    />
  );
}
