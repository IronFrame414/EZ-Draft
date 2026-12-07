// EZD-1913c (editor plan 5.3 "features plug in"; 2.1 "Header tabs Plan, 3D, Sheets", "3D scene"): the 3D view as a
// registry feature, moved unchanged out of ProjectEditor.
// EZD-1001a (phase-10.md EZD-1001a; S07 Data shown, States; 11 rules 4, 6, 7): the 3D tab, listed once the plan
// canvas is up (Q-0500). Its scene loads as the lazy `scene-3d` module on the first press of 3D, is built from the
// routed store (the model in memory) and kept current per changed object, and is drawn into the plan's one renderer
// (`plan.showScene`), so a tab switch makes no WebGL context. The scene is made on the first press of 3D and kept
// while the session lasts, so a later switch back to 3D draws it at once; it is dropped with the session. Plan's
// overlays, rail, left panel and inspector are off while 3D shows; the canvas region shows the sync footer ("Updating
// from plan" while the scene loads, then "Model synced with plan") and the empty message.
// EZD-2009 (AC-EZD-2009-1): the scene's chunk is downloaded while the editor is idle, after the person's first input.
// EZD-1911: the 3D dev hook and the editor hook's `scene3dLoaded` stay in dev-hooks.ts; this feature gives them the
// scene, whether it shows, and whether its module is in (devParts).
// EZD-1005 (S07 Layout "Left panel: ... Layers (visibility, opacity), footer 'Model synced with plan'"): the 3D
// screen's left panel holds the Layers rows and the sync footer, which moved there from the canvas: "Updating from
// plan" while the scene loads, then the lazy panel (Layers, with their own messages, and "Model synced with plan"). The scene gets the Polycam GLB link the page signed, for the Scan mesh row.
// EZD-1006 (S07 "Save view", "Saved view row"): with the scene, the project's saved views are made and read; the left
// panel lists them and, with Edit model (no lock), the canvas toolbar has Save view.
// EZD-1003 (S07 Controls "Walk", "Look up"; vault/build/assumptions/EZD-1003.md Settled "Eye height", "Walk keys and U
// are key-map rows"): the canvas gets the key map (walk keys, U) and the Defaults (walk_eye_height).
// EZD-1015 (vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops Plan"): the
// lazy module's `attach` starts the session's memory guard as soon as the module is in, and makes the scene once 3D
// is pressed; while the shared canvas's context is lost the feature is on and fills Plan's state row with the inline
// error and Retry (lazy too: the editor's first download has no room for it, 11 Budgets).
// EZD-1017 (S03 Live 3D preview, Open 3D): the module also gets the page and `setOpened`: the first inspector preview
// asks for the scene on Plan as a press of 3D does, and it is kept when 3D is pressed; the lazy module does the rest.
// EZD-1012 (04 Tool rail Measure "Every editor tab"; vault/build/assumptions/EZD-1012.md Settled "The rail Measure
// (Shift+L) works on 3D"): the 3D screen's rail (lazy, with the scene): Select and Measure for every viewer.
// EZD-1007 (S07 Controls "Click object", "Right-click object", "Apply finish", "Selected object details"; Layout
// "Inspector: ... selected object details"; vault/build/assumptions/EZD-1007.md Settled rows): a pick in 3D selects
// the object in the editor's selection, and the 3D inspector shows the same panel as Plan for it (edits through the
// same paths) with, for a wall face, floor, ceiling or top, the Finish section. Apply finish needs Edit model and the
// edit lock. Edit in plan opens Plan with the object selected and shown (EZD-207b showObject).
// EZD-1008 (S07 Layout "Tool rail: standard rail plus the code Check button. Drawing tools switch to the Plan tab with
// that tool active"; 04 Tool rail "Shown on"; AC-EZD-1008-1; vault/build/assumptions/EZD-1008.md Settled "Rail on 3D",
// "Check results on 3D"): the 3D screen keeps the standard rail (standardRail), used as lazy/scene-3d/rail-3d.ts makes
// it with the scene. The code check's pill and list show on 3D too.
import { useEffect, useState } from 'react';
import type { Scene3d, Scene3dOwn } from '../../lazy/scene-3d';
import { LazyInspectorPanel } from '../editor-lazy-parts';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import { loadAfterFirstInput } from '../plan/scene-warmup';
import { lazyPart } from '../shared/lazy-part';
import styles from './scene-3d.module.css';
import type { EditorFeature, EditorFeatureContext } from './types';

// EZD-1001a (11 rule 7): the 3D scene loads on the first press of the 3D tab.
// EZD-1005: with the Layers rows' own messages.
const scene3dModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/scene-3d-layers.messages'),
    import('../../lazy/scene-3d'),
  ),
);

// EZD-2009: for the editor dev hook (whether the scene module is in).
const scene3dLoaded = () => scene3dModule.peek() !== undefined;

// EZD-1007: one lazy part for the 3D screen's canvas overlay, left panel, rail, inspector and Plan's context-lost error
// (lazy/scene-3d/Part3d.tsx reads what each needs from the context: the entry's size, 11 Budgets).
const Lazy3d = lazyPart(scene3dModule, 'Part3d');

export type { Scene3dOwn };

const ownOf = (ctx: EditorFeatureContext): Scene3dOwn | undefined =>
  ctx.own?.get('scene-3d') as Scene3dOwn | undefined;

const sceneOf = (ctx: EditorFeatureContext): Scene3d | null => ownOf(ctx)?.scene ?? null;

const shows = (ctx: EditorFeatureContext): boolean =>
  ctx.planUp === true && ctx.chosenView === '3d';

const NONE: Scene3dOwn = { scene: null };

function useScene3dOwn(ctx: EditorFeatureContext): Scene3dOwn {
  const page = ctx.page;
  // EZD-1005: the scene module reads the routed store, the phase and the floors from the controllers itself, and
  // the Polycam GLB link the page signed for the Scan mesh row (the entry's size, EZD-423).
  const controllers = ctx.ready?.controllers;
  const meshUrl = ctx.ready?.meshUrl;
  const [opened, setOpened] = useState(false);
  const [own, setOwn] = useState(NONE);
  const projectId = ctx.projectId;
  // Each press of 3D opens it (after a failed load, the next press tries again).
  useEffect(
    () =>
      page?.viewPressed.add((v) => {
        if (v === '3d') setOpened(true);
      }),
    [page],
  );
  // EZD-2009: the chunk is fetched while the editor is idle after the first input; a press of 3D fetches it at once.
  // EZD-1015: once it is in, the module's `attach` does the rest (the memory guard; with 3D pressed, the scene).
  const wanted = opened || ctx.planUp === true;
  useEffect(() => {
    if (!wanted || !controllers) return;
    let live = true;
    let stop: (() => void) | undefined;
    const start = () => {
      scene3dModule.load().then(
        (m) => {
          if (live) stop = m.attach(controllers, meshUrl, projectId, opened, setOwn, page, setOpened);
        },
        () => {
          // The footer stays on "Updating from plan"; the next press of 3D tries the load again.
          if (live) setOpened(false);
        },
      );
    };
    const cancel = opened ? start() : loadAfterFirstInput(start);
    return () => {
      live = false;
      cancel?.();
      stop?.();
      setOwn(NONE);
    };
  }, [wanted, opened, controllers, meshUrl, projectId, page]);
  const show3d = shows(ctx);
  const scene = own.scene;
  useEffect(() => {
    controllers?.plan.showScene(show3d ? scene : null);
  }, [controllers, show3d, scene]);
  return own;
}

function SyncFooter() {
  const t = useT();
  return (
    <p className={styles.sync3d} data-testid="scene-3d-sync" role="status">
      {t('office.scene3d.updating')}
    </p>
  );
}

export const feature: EditorFeature = {
  id: 'scene-3d',
  order: 500,
  // EZD-1015: also on while the shared canvas's context is lost, for Plan's inline error.
  active: (ctx) => shows(ctx) || ownOf(ctx)?.lost === true,
  stateRow: (ctx) =>
    ownOf(ctx)?.lost && ctx.ready ? <Lazy3d ctx={ctx} part="lost" /> : null,
  useOwn: useScene3dOwn,
  // EZD-1008: the standard rail once the scene's rail use is in (none while the scene loads, as before).
  screen: {
    view: '3d',
    available: (ctx) => ctx.planUp === true,
    shows,
    standardRail: (ctx) => ownOf(ctx)?.rail !== undefined,
  },
  screenCanvas: (ctx) => sceneOf(ctx) && <Lazy3d ctx={ctx} part="canvas" />,
  // EZD-1007: while something is picked (the lazy module says so), the inspector part.
  // EZD-1010: and while the model has design options (the part's Design options).
  screenInspector: (ctx) =>
    ownOf(ctx)?.picked || ownOf(ctx)?.hasOptions ? (
      <Lazy3d ctx={ctx} part="inspector" Panel={LazyInspectorPanel} />
    ) : null,
  // EZD-1008: the standard rail on 3D (lazy/scene-3d/rail-3d.ts; EZD-1012's Select and Measure among its tools).
  railProps: (ctx) => (shows(ctx) ? { screen: ownOf(ctx)?.rail } : {}),
  screenLeftPanel: (ctx) => (sceneOf(ctx) ? <Lazy3d ctx={ctx} part="left" /> : <SyncFooter />),
  devParts: (ctx) => ({ scene3d: sceneOf(ctx), show3d: shows(ctx), scene3dLoaded }),
};
