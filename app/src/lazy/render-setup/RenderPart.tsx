'use client';
// EZD-1106: the Render screen's lazy parts, read from the editor's feature context: the canvas (step bar and preview),
// the left panel (angle picker) and the status bar's Angle. The page's setup store is the render feature's own; the 3D
// scene and its saved views are the scene-3d feature's (made on the first press of 3D, or of Model view here).
// EZD-1107: the canvas also gets the room Align to model's handles stand for (align-room.ts).
// EZD-1108: and the inspector (Step 2: style and direction) and the status bar's Style.
// EZD-1109: the inspector's Quality cards and Generate, and the status bar's Tier; one Generate state per page's setup.
// EZD-1110: the canvas's Renders list under the preview; one list per page's setup.
// EZD-1113: Rerun with tweak (?rerun=<render>) copies that render's settings into the page's setup, once.
// EZD-1118: the 3D screen's ask (Render A/B/C, iPad Fast render; scene-3d/render-request.ts) is taken once: its camera
// becomes the angle, its options are queued and its tier is picked.
// EZD-1117: the status bar's allowance left.
// EZD-1105: the inspector's Render on this device, under the Photoreal card: the 3D scene's model and the angle's camera
// (the chosen unsaved camera, or the saved view's), the option shown in 3D and the objects the angle shows, as Generate
// reads them; a save reads the Renders list again. The dev hooks switch lets the browser test set a test size.
// EZD-3137: Generate's bundle source: the bundle builder (bundle.ts), loaded by import() only when a press runs, from the
// page's model at the press and the project's selections.
// EZD-3138: and the press's scene: the angle's camera (the chosen unsaved camera, or the saved view's) and the output
// size. EZD-3145 (bundle-size.ts removed): the size and samples of the press's quality level (lib/renders/quality.ts
// qualityOutput); the 3D screen's Fast render ask picks Preview.
// EZD-3147 (2.5D build spec "Flow of one render" step 1; AC-EZD-3147-1, -2, -3): a bundle render's screen (the setup's
// path, cameras.ts) is the Cameras panel on the left (saved views, presets, Current 3D view), the scene from the pick in
// the canvas, and Quality with Render in the inspector; no step bar, Style step or site photo, which stay on the AI path
// (editor/features/render.tsx). The press's camera comes from cameras.ts cameraOfAngle.
// EZD-3149 (AC-EZD-3149-2; server/renders/ai-switch.ts): without the page's aiRenders (AI client renders off) the
// screen is always a bundle render's, whatever the setup's path (a Rerun with tweak of an AI render sets 'ai').
import { useEffect, useMemo, useSyncExternalStore, type ReactElement } from 'react';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { ValueStore } from '../../editor/shared/value-store';
import type { RailScreen } from '../../editor/tools/DrawingRail';
import type { Scene3dOwn } from '../scene-3d';
import { alignRoom } from './align-room';
import { qualityOutput } from '../../lib/renders/quality';
import { deviceRenderFor, type DeviceScene } from './device-render';
import { DeviceRenderLink, type DeviceRenderInputs } from './DeviceRenderLink';
import { takeCameraRequest, type RenderSetupState } from './angle';
import { AnglePanel } from './AnglePanel';
import { BundleCanvas } from './BundleCanvas';
import { cameraOfAngle, renderPathOf, tabCameraFor } from './cameras';
import { CamerasPanel } from './CamerasPanel';
import { GenerateButton } from './GenerateButton';
import { cameraPresets } from './presets';
import { QualityPanel } from './QualityPanel';
import styles from './RenderSetup.module.css';
import { generateFor } from './generate';
import { TierStatus } from './GenerateButton';
import { AllowanceStatus, AngleStatus, RenderCanvas } from './RenderSetup';
import { RendersList } from './RendersList';
import { rendersListFor } from './renders-list';
import { startRerun } from './rerun';
import { StylePanel, StyleStatus } from './StylePanel';
import { useScene3dParts } from './scene-3d-link';
import { setupDataFor } from './setup-data';
import { visibleObjectIds } from './visible-ids';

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
  part: 'canvas' | 'left' | 'status' | 'inspector';
}): ReactElement | null {
  const own = ctx.own?.get('render') as RenderOwn | undefined;
  const scene3d = ctx.own?.get('scene-3d') as Scene3dOwn | undefined;
  const scene = scene3d?.scene ?? null;
  const parts = useScene3dParts(scene !== null);
  // EZD-1107: the room Align to model's handles stand for, on the floor shown, at that floor's level.
  const store = ctx.store;
  const objects = useSyncExternalStore(
    (l) => store?.subscribe(l) ?? (() => {}),
    () => store?.getState().objects ?? null,
    () => store?.getState().objects ?? null,
  );
  const floors = ctx.floors;
  const floorId = useSyncExternalStore(
    (l) => floors?.subscribe(l) ?? (() => {}),
    () => floors?.getState().chosenId ?? null,
    () => floors?.getState().chosenId ?? null,
  );
  const room = useMemo(() => {
    if (objects === null || part !== 'canvas') return null;
    const level = floorId === null ? 0 : (scene?.elevationOf(floorId) ?? 0);
    return alignRoom(objects, floorId, level);
  }, [objects, floorId, scene, part]);
  // EZD-3147: the presets of every room, each on its own floor's level.
  const presets = useMemo(() => {
    if (objects === null || part !== 'left') return [];
    return cameraPresets(objects, (floor) => scene?.elevationOf(floor) ?? 0);
  }, [objects, scene, part]);
  const projectId = ctx.projectId;
  useEffect(() => {
    if (own === undefined) return;
    const data = setupDataFor(projectId, own.setup);
    void startRerun({ projectId, setup: own.setup, data, generate: generateFor(projectId, own.setup, data) });
  }, [own, projectId]);
  // EZD-3147: the setup's path, read live (a rerun of an AI render moves the page onto the AI path).
  // EZD-3149: the same read for the server snapshot (the store is the page's own, in memory), so a static render shows
  // the path the browser does.
  const setupStore = own?.setup;
  const pathNow = () => (setupStore === undefined ? 'bundle' : renderPathOf(setupStore.get()));
  const path = useSyncExternalStore((l) => setupStore?.subscribe(l) ?? (() => {}), pathNow, pathNow);
  const asks = parts?.renderRequest;
  const ask = useSyncExternalStore(
    (l) => asks?.subscribe(l) ?? (() => {}),
    () => asks?.get() ?? null,
    () => null,
  );
  useEffect(() => {
    // One of the screen's parts takes it; the others find it gone.
    if (own === undefined || asks === undefined || ask === null) return;
    if (ask.projectId !== projectId || asks.get() !== ask) return;
    asks.set(null);
    own.setup.set(takeCameraRequest(own.setup.get(), ask));
    if (ask.tier !== null) {
      const g = generateFor(projectId, own.setup, setupDataFor(projectId, own.setup));
      g.pick(ask.tier);
      // EZD-3145: the iPad Fast render is a quick look, so a bundle press starts at Preview.
      if (ask.tier === 'fast') g.pickQuality('preview');
    }
  }, [own, asks, ask, projectId]);
  if (own === undefined) return null;
  const setup = own.setup;
  const data = setupDataFor(ctx.projectId, setup);
  // EZD-1109 (Settled "Current option"): the design option shown in 3D (EZD-1010), read at the press.
  const generate = generateFor(ctx.projectId, setup, data);
  const own3d = ctx.own;
  generate.setDesignOption(() => {
    const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
    return s3?.options?.getChoice().option?.id ?? null;
  });
  // EZD-1115 (Settled "visible_object_ids at request"): the objects the angle shows, from the scene and model now.
  generate.setVisibleIds((s) => {
    const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
    return visibleObjectIds(s, {
      scene: s3?.scene ?? null,
      objects: store?.getState().objects ?? null,
      viewCamera: (id) => data.get().views.list.find((v) => v.id === id) ?? null,
    });
  });
  // EZD-3137: a model angle's press builds the bundle from the model at the press.
  const bundleProject = ctx.projectId;
  generate.setBundle(async (quality) => {
    const objects = store?.getState().objects;
    if (objects === undefined) throw new Error('render_setup.no_model');
    const { renderBundleFor } = await import('./bundle');
    const camera = cameraOfAngle(setup.get().angle, data.get().views.list);
    if (camera === null) throw new Error('render_setup.no_angle');
    const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
    const shown = s3?.scene?.camera as { aspect?: unknown } | undefined;
    const aspect = typeof shown?.aspect === 'number' ? shown.aspect : 4 / 3;
    return renderBundleFor(bundleProject, objects, { camera, output: qualityOutput(quality, aspect) });
  });
  const bundle = path === 'bundle' || ctx.props?.aiRenders !== true;
  if (part === 'left')
    return bundle ? (
      <CamerasPanel
        setup={setup}
        data={data}
        presets={presets}
        tabCamera={tabCameraFor(setup)}
        modeLineOf={parts?.modeLineOf}
      />
    ) : (
      <AnglePanel setup={setup} data={data} scene={scene} parts={parts} />
    );
  if (part === 'status')
    return (
      <>
        <AngleStatus setup={setup} />
        {bundle ? null : <StyleStatus setup={setup} />}
        <TierStatus setup={setup} generate={generate} />
        <AllowanceStatus data={data} />
      </>
    );
  // EZD-1108: Step 2's inspector (style, the four ways to direct the render, selections, approval note).
  if (part === 'inspector') {
    const deviceInputs: DeviceRenderInputs = {
      scene: (s): DeviceScene | null => {
        const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
        const sc = s3?.scene ?? null;
        const angle = s.angle;
        if (sc === null || angle === null) return null;
        const camera = cameraOfAngle(angle, data.get().views.list);
        if (camera === null) return null;
        const shown = sc.camera as { aspect?: unknown };
        const aspect = typeof shown.aspect === 'number' ? shown.aspect : 4 / 3;
        return { model: sc.object, camera, aspect };
      },
      designOptionId: () => {
        const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
        return s3?.options?.getChoice().option?.id ?? null;
      },
      visibleObjectIds: (s) => {
        const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
        return visibleObjectIds(s, {
          scene: s3?.scene ?? null,
          objects: store?.getState().objects ?? null,
          viewCamera: (id) => data.get().views.list.find((v) => v.id === id) ?? null,
        });
      },
      onSaved: () => void rendersListFor(ctx.projectId, setup).load(setup.get().angle),
    };
    const device = (
      <DeviceRenderLink
        device={deviceRenderFor(ctx.projectId, setup, ctx.props?.devHooks === true)}
        setup={setup}
        inputs={deviceInputs}
      />
    );
    // EZD-3147: a bundle render's inspector: Quality and Render.
    if (bundle)
      return (
        <div className={styles.panel} data-testid="render-bundle-panel">
          <QualityPanel generate={generate} device={device} />
          <GenerateButton setup={setup} generate={generate} word="render" />
        </div>
      );
    return <StylePanel setup={setup} objects={objects} generate={generate} device={device} />;
  }
  const renders = (
    <RendersList setup={setup} list={rendersListFor(ctx.projectId, setup)} generate={generate} />
  );
  if (bundle)
    return <BundleCanvas setup={setup} data={data} scene={scene} parts={parts} renders={renders} />;
  return (
    <RenderCanvas
      setup={setup}
      data={data}
      scene={scene}
      parts={parts}
      views={scene3d?.views ?? null}
      canSaveAngle={ctx.ready?.canEditModel === true}
      bindings={ctx.ready?.bindings}
      room={room}
      renders={renders}
    />
  );
}
