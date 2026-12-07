// EZD-1613: the Takeoff screen's parts by place, as the feature (editor/features/takeoff.tsx) draws them: the left
// panel part, the table in the plan's place, and the inspector.
// EZD-1615: and whether the viewer holds Export (the table's Export CSV).
import type { ReactElement } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { FeaturePage } from '../../editor/shared/feature-page';
import { createTakeoffUi, type TakeoffUi } from '../../lib/takeoff/takeoff-ui';
import { TakeoffInspector } from './TakeoffInspector';
import { TakeoffPanel } from './TakeoffPanel';
import { TakeoffTable } from './TakeoffTable';
import type { TakeoffPartProps } from './use-takeoff-screen';

export type TakeoffPartName = 'panel' | 'table' | 'inspector';

// The shared state of each editor page, made when its first part draws.
const uis = new WeakMap<FeaturePage, TakeoffUi>();

export function takeoffUiOf(page: FeaturePage): TakeoffUi {
  let ui = uis.get(page);
  if (ui === undefined) uis.set(page, (ui = createTakeoffUi()));
  return ui;
}

/** The feature's props: the part and the feature context (the feature draws a part only once ready, with a page). */
export type TakeoffPartInput = { readonly part: TakeoffPartName; readonly ctx: EditorFeatureContext };

export function TakeoffPart({ part, ctx }: TakeoffPartInput): ReactElement | null {
  if (!ctx.ready || !ctx.page) return null;
  const p: TakeoffPartProps = {
    ui: takeoffUiOf(ctx.page),
    ready: ctx.ready,
    projectId: ctx.projectId,
    mayEdit: ctx.mayEdit,
    canSeeCosts: !!ctx.props?.canSeeCosts,
    canExport: ctx.props?.canExport === true,
  };
  if (part === 'panel') return <TakeoffPanel {...p} />;
  if (part === 'inspector') return <TakeoffInspector {...p} />;
  return <TakeoffTable {...p} />;
}
