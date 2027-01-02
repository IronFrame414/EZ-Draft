// EZD-1106 (S08 Entry points "Render tab in the header"; S08 Layout "Standard editor shell, with these differences: Tool
// rail: standard rail plus the code Check button. Left panel: 'Angle · Pick the camera first' ... Canvas: step bar ...";
// S08 Controls; AC-EZD-1106-1, -2; vault/build/assumptions/EZD-1106.md Settled rows): the Render tab as a registry
// feature. The tab is listed once the plan canvas is up (as 3D). Its setup (lazy/render-setup, with its own messages)
// loads on the first press of Render (11 rule 7), so the editor's first download carries none of it. The page keeps one
// setup store (the chosen angle, the step, Model view) for its life, so leaving the tab and coming back keeps the
// setup. The screen keeps the standard rail once the module is in (lazy/render-setup/rail-render.ts).
// Model view (orbit): while it is on, the 3D scene (the scene-3d feature's, asked for by the lazy part) is drawn by the
// plan's one renderer under the Render canvas, as on the 3D tab, so no second WebGL context is made; leaving Model view
// or the tab hands the renderer back (this hook's effect runs after the scene-3d feature's, whose own effect clears it
// when 3D is not shown).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { RenderOwn, RenderSetupState } from '../../lazy/render-setup';
import type { Scene3dOwn } from '../../lazy/scene-3d';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { lazyPart, useLazy } from '../shared/lazy-part';
import { createValueStore } from '../shared/value-store';
import type { EditorFeature, EditorFeatureContext } from './types';

const renderModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/render-setup.messages'),
    import('../../lazy/render-setup'),
  ),
);

const LazyRender = lazyPart(renderModule, 'RenderPart');

// The setup before anything is chosen (lazy/render-setup/angle.ts INITIAL_SETUP, kept here so the editor entry does
// not import the module).
const INITIAL: RenderSetupState = { angle: null, step: 'angle', orbit: false };

// EZD-3147 (decision "3. AI render code": "Leave it switched off"; vault/build/assumptions/EZD-3147.md "AI path kept for
// its tests"): the Render view is a bundle render's (Cameras panel, Quality, Render). The AI path (Angle, Style,
// Generate, site photos) opens only where the page has dev hooks (never in production) and its address has render=ai.
// EZD-3149 (AC-EZD-3149-2): and only with AI client renders on (the server switch, page prop aiRenders).
export function initialSetup(ctx: EditorFeatureContext): RenderSetupState {
  const ai =
    ctx.props?.aiRenders === true &&
    ctx.props?.devHooks === true &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('render') === 'ai';
  return ai ? { ...INITIAL, path: 'ai' } : INITIAL;
}

const bundlePath = (ctx: EditorFeatureContext, s: RenderSetupState | undefined): boolean =>
  s !== undefined && (s.path !== 'ai' || ctx.props?.aiRenders !== true);

const shows = (ctx: EditorFeatureContext): boolean =>
  ctx.planUp === true && ctx.chosenView === 'render';

const ownOf = (ctx: EditorFeatureContext): RenderOwn | undefined =>
  ctx.own?.get('render') as RenderOwn | undefined;

function useRenderOwn(ctx: EditorFeatureContext): RenderOwn {
  const [setup] = useState(() => createValueStore<RenderSetupState>(initialSetup(ctx)));
  const state = useSyncExternalStore(setup.subscribe, setup.get, setup.get);
  const show = shows(ctx);
  const mod = useLazy(renderModule, show);
  const page = ctx.page;
  const rail = useMemo(() => mod?.railRender(page), [mod, page]);
  const controllers = ctx.ready?.controllers;
  const scene = (ctx.own?.get('scene-3d') as Scene3dOwn | undefined)?.scene ?? null;
  // EZD-3147: a bundle render's canvas shows the scene from the picked camera (lazy/render-setup/BundleCanvas.tsx).
  const orbit = show && (state.orbit || bundlePath(ctx, state));
  useEffect(() => {
    if (!orbit || scene === null || controllers === undefined) return;
    controllers.plan.showScene(scene);
    return () => controllers.plan.showScene(null);
  }, [orbit, scene, controllers]);
  return useMemo(() => (rail === undefined ? { setup } : { setup, rail }), [setup, rail]);
}

export const feature: EditorFeature = {
  id: 'render',
  order: 560,
  active: shows,
  usePage: useRenderOwn,
  screen: {
    view: 'render',
    available: (ctx) => ctx.planUp === true,
    shows,
    standardRail: (ctx) => ownOf(ctx)?.rail !== undefined,
  },
  railProps: (ctx) => (shows(ctx) ? { screen: ownOf(ctx)?.rail } : {}),
  screenCanvas: (ctx) => (ctx.ready ? <LazyRender ctx={ctx} part="canvas" /> : null),
  screenLeftPanel: (ctx) => (ctx.ready ? <LazyRender ctx={ctx} part="left" /> : null),
  screenStatusStart: (ctx) => (ctx.ready ? <LazyRender ctx={ctx} part="status" /> : null),
  // EZD-1108 (S08 Layout "Inspector (Step 2)"): Step 2's inspector, once an angle is chosen (Steps 2 and 3 are locked
  // until then).
  // EZD-3147: a bundle render's inspector (Quality and Render) shows before a camera is picked, with Render disabled.
  screenInspector: (ctx) =>
    ctx.ready &&
    shows(ctx) &&
    (ownOf(ctx)?.setup.get().angle != null || bundlePath(ctx, ownOf(ctx)?.setup.get())) ? (
      <LazyRender ctx={ctx} part="inspector" />
    ) : null,
};
