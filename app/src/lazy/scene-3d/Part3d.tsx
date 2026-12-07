'use client';
// EZD-1007 (11 Budgets "editor before its lazy parts 500 KB"; EZD-120c B11): the 3D feature's one lazy part. The
// editor's feature (editor/features/scene-3d.tsx) names the part and hands over its context; which component that is
// and what it reads from the context is decided here, so the editor's first download holds one lazy part for 3D
// instead of four. `canvas` is the overlay, `left` the left panel, `rail` the rail (EZD-1012), `lost` Plan's context-lost error, `inspector` the
// picked object's inspector (with `Panel`, the editor's lazy inspector panel).
import type { ReactElement, ReactNode } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { InspectorPanelProps } from '../inspector-panel';
import { Inspector3d } from './Finish3d';
import { Panel3d } from './Layers3d';
import { Rail3d } from './Measure3d';
import { PlanLost } from './PlanContextLost';
import type { Scene3d } from './scene';
import { Scene3dOverlay } from './Scene3dOverlay';

export function Part3d({
  ctx,
  part,
  Panel,
}: {
  ctx: EditorFeatureContext;
  part: 'canvas' | 'left' | 'lost' | 'inspector' | 'rail';
  Panel?: (props: InspectorPanelProps) => ReactNode;
}): ReactElement | null {
  const scene = (ctx.own?.get('scene-3d') as { scene?: Scene3d | null } | undefined)?.scene ?? null;
  if (part === 'lost') return ctx.ready ? <PlanLost plan={ctx.ready.controllers.plan} /> : null;
  if (part === 'inspector') return Panel ? <Inspector3d ctx={ctx} Panel={Panel} /> : null;
  if (scene === null) return null;
  if (part === 'rail') return <Rail3d scene={scene} bindings={ctx.ready?.bindings} />;
  return part === 'canvas' ? (
    <Scene3dOverlay scene={scene} ctx={ctx} />
  ) : (
    <Panel3d scene={scene} ctx={ctx} />
  );
}
