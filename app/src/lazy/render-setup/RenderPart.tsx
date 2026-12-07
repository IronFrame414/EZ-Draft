'use client';
// EZD-1106: the Render screen's lazy parts, read from the editor's feature context: the canvas (step bar and preview),
// the left panel (angle picker) and the status bar's Angle. The page's setup store is the render feature's own; the 3D
// scene and its saved views are the scene-3d feature's (made on the first press of 3D, or of Model view here).
import type { ReactElement } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { ValueStore } from '../../editor/shared/value-store';
import type { RailScreen } from '../../editor/tools/DrawingRail';
import type { Scene3dOwn } from '../scene-3d';
import type { RenderSetupState } from './angle';
import { AnglePanel } from './AnglePanel';
import { AngleStatus, RenderCanvas } from './RenderSetup';
import { useScene3dParts } from './scene-3d-link';
import { setupDataFor } from './setup-data';

/** What the render feature keeps for the page (editor/features/render.tsx). */
export type RenderOwn = {
  readonly setup: ValueStore<RenderSetupState>;
  readonly rail?: RailScreen;
};

export function RenderPart({
  ctx,
  part,
}: {
  ctx: EditorFeatureContext;
  part: 'canvas' | 'left' | 'status';
}): ReactElement | null {
  const own = ctx.own?.get('render') as RenderOwn | undefined;
  const scene3d = ctx.own?.get('scene-3d') as Scene3dOwn | undefined;
  const scene = scene3d?.scene ?? null;
  const parts = useScene3dParts(scene !== null);
  if (own === undefined) return null;
  const setup = own.setup;
  const data = setupDataFor(ctx.projectId, setup);
  if (part === 'left') return <AnglePanel setup={setup} data={data} scene={scene} parts={parts} />;
  if (part === 'status') return <AngleStatus setup={setup} />;
  return (
    <RenderCanvas
      setup={setup}
      data={data}
      scene={scene}
      parts={parts}
      views={scene3d?.views ?? null}
      canSaveAngle={ctx.ready?.canEditModel === true}
      bindings={ctx.ready?.bindings}
    />
  );
}
