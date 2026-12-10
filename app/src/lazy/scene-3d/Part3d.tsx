'use client';
// EZD-1007 (11 Budgets "editor before its lazy parts 500 KB"; EZD-120c B11): the 3D feature's one lazy part. The
// editor's feature (editor/features/scene-3d.tsx) names the part and hands over its context; which component that is
// and what it reads from the context is decided here, so the editor's first download holds one lazy part for 3D
// instead of four. `canvas` is the overlay, `left` the left panel, `lost` Plan's context-lost error, `inspector` the
// picked object's inspector (with `Panel`, the editor's lazy inspector panel). EZD-1008: the 3D tab shows the standard
// rail (features/scene-3d.tsx), so EZD-1012's `rail` part is gone.
// EZD-1010: `inspector` also holds the Design options (Options3d) while the model has options.
// EZD-1118: and hands them the project and scene for Render A/B/C.
// EZD-1206: and, with Send to client, the Send dialog's opener for Send options to client.
import type { ReactElement, ReactNode } from 'react';
import type { SendOwn } from '../../editor/features/send';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { InspectorPanelProps } from '../inspector-panel';
import { Inspector3d } from './Finish3d';
import type { OptionCosts } from './option-costs';
import type { OptionView } from './option-view';
import { Options3d } from './Options3d';
import { Panel3d } from './Layers3d';
import { PlanLost } from './PlanContextLost';
import type { Scene3d } from './scene';
import { Scene3dOverlay } from './Scene3dOverlay';

export function Part3d({
  ctx,
  part,
  Panel,
}: {
  ctx: EditorFeatureContext;
  part: 'canvas' | 'left' | 'lost' | 'inspector';
  Panel?: (props: InspectorPanelProps) => ReactNode;
}): ReactElement | null {
  const own = ctx.own?.get('scene-3d') as
    | {
        scene?: Scene3d | null;
        picked?: boolean;
        options?: OptionView;
        costs?: OptionCosts;
        hasOptions?: boolean;
      }
    | undefined;
  const scene = own?.scene ?? null;
  if (part === 'lost') return ctx.ready ? <PlanLost plan={ctx.ready.controllers.plan} /> : null;
  // EZD-1010: Design options (when the model has options), then the picked object's details, read and edited through
  // the current option's model (option-view.ts).
  if (part === 'inspector') {
    const r = ctx.ready;
    // EZD-1118: Render A/B/C draws the options from the scene, so it needs one.
    const render = scene === null ? null : { projectId: ctx.projectId, scene };
    // EZD-1206: Send options to client opens the header's Send dialog (no lock needed).
    const sendOwn = ctx.own?.get('send') as SendOwn | undefined;
    const send =
      ctx.props?.canSend === true && sendOwn !== undefined
        ? {
            projectId: ctx.projectId,
            open: () => sendOwn.open(null),
            online: sendOwn.online,
          }
        : null;
    return (
      <>
        {own?.hasOptions && own.options && own.costs && r ? (
          <Options3d
            view={own.options}
            routed={r.controllers.routed}
            costs={own.costs}
            canEditModel={r.canEditModel}
            mayEdit={ctx.mayEdit}
            render={render}
            send={send}
          />
        ) : null}
        {own?.picked && Panel ? <Inspector3d ctx={ctx} Panel={Panel} store={own.options?.store} /> : null}
      </>
    );
  }
  if (scene === null) return null;
  return part === 'canvas' ? (
    <Scene3dOverlay scene={scene} ctx={ctx} />
  ) : (
    <Panel3d scene={scene} ctx={ctx} />
  );
}
