'use client';

// EZD-1413 (S21 Layout "Left panel list of pending measurements; canvas shows the plan with the measured object
// highlighted; inspector with detail, photo and actions"): the screen's parts by place, as the feature
// (editor/features/field-measurements.tsx) draws them. The two parts share one state per editor page, so the list and
// the inspector stay in step and survive the editor's reopen after an Approve. A row selects the measured object and
// brings it into view on the plan (the plan's own selection outline is the highlight).
import { useEffect, type ReactElement } from 'react';
import { fieldConflictsPath } from '../../lib/field-conflicts/types';
import type { EditorFeatureContext } from '../features/types';
import type { FeaturePage } from '../shared/feature-page';
import { FieldMeasurementsCanvas } from './FieldMeasurementsCanvas';
import { FieldMeasurementsInspector } from './FieldMeasurementsInspector';
import { FieldMeasurementsPanel } from './FieldMeasurementsPanel';
import { createReviewUi, loadReview, type ReviewUi } from './review-ui';

export type FieldMeasurementsPartName = 'panel' | 'inspector' | 'canvas';

const uis = new WeakMap<FeaturePage, ReviewUi>();

export function reviewUiOf(page: FeaturePage): ReviewUi {
  let ui = uis.get(page);
  if (ui === undefined) uis.set(page, (ui = createReviewUi()));
  return ui;
}

export type FieldMeasurementsPartInput = {
  readonly part: FieldMeasurementsPartName;
  readonly ctx: EditorFeatureContext;
  readonly onClose: () => void;
};

export function FieldMeasurementsPart({ part, ctx, onClose }: FieldMeasurementsPartInput): ReactElement | null {
  const ready = ctx.ready;
  const page = ctx.page;
  const ui = page === undefined ? null : reviewUiOf(page);
  const projectId = ctx.projectId;
  // The list is read each time the panel shows (and after the editor reopens on an Approve).
  useEffect(() => {
    if (part === 'panel' && ui !== null && ready !== undefined) void loadReview(ui, projectId);
  }, [part, ui, ready, projectId]);
  if (ready === undefined || ui === null) return null;

  const showObject = (id: string) => {
    ready.controllers.selection.select([id]);
    ready.controllers.plan.handle.showObject(id);
  };

  if (part === 'canvas')
    return (
      <FieldMeasurementsCanvas
        ui={ui}
        handle={ready.controllers.plan.handle}
        canManageDefaults={ctx.canManageDefaults}
      />
    );
  if (part === 'panel')
    return (
      <FieldMeasurementsPanel
        ui={ui}
        onClose={onClose}
        onRetry={() => void loadReview(ui, projectId)}
        showObject={showObject}
        conflictsHref={fieldConflictsPath(projectId)}
      />
    );
  return (
    <FieldMeasurementsInspector
      ui={ui}
      projectId={projectId}
      canEditModel={ready.canEditModel}
      mayEdit={ctx.mayEdit}
      lockEpoch={() => ready.session.model.lockEpoch}
      openInPlan={(id) => {
        onClose();
        showObject(id);
      }}
      onApproved={() => {
        // The model changed on the server: the editor opens again on it (the panel reads the list on its return).
        if (ctx.reopen !== undefined) ctx.reopen();
        else void loadReview(ui, projectId);
      }}
      onRejected={() => void loadReview(ui, projectId)}
    />
  );
}
