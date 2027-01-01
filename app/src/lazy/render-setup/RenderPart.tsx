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
  const projectId = ctx.projectId;
  useEffect(() => {
    if (own === undefined) return;
    const data = setupDataFor(projectId, own.setup);
    void startRerun({ projectId, setup: own.setup, data, generate: generateFor(projectId, own.setup, data) });
  }, [own, projectId]);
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
    const angle = setup.get().angle;
    const camera =
      angle?.kind === 'camera'
        ? angle.camera
        : angle?.kind === 'view'
          ? (data.get().views.list.find((v) => v.id === angle.cameraViewId) ?? null)
          : null;
    if (camera === null) throw new Error('render_setup.no_angle');
    const s3 = own3d?.get('scene-3d') as Scene3dOwn | undefined;
    const shown = s3?.scene?.camera as { aspect?: unknown } | undefined;
    const aspect = typeof shown?.aspect === 'number' ? shown.aspect : 4 / 3;
    return renderBundleFor(bundleProject, objects, { camera, output: qualityOutput(quality, aspect) });
  });
  if (part === 'left') return <AnglePanel setup={setup} data={data} scene={scene} parts={parts} />;
  if (part === 'status')
    return (
      <>
        <AngleStatus setup={setup} />
        <StyleStatus setup={setup} />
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
        const camera =
          angle.kind === 'camera'
            ? angle.camera
            : angle.kind === 'view'
              ? (data.get().views.list.find((v) => v.id === angle.cameraViewId) ?? null)
              : null;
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
    return (
      <StylePanel
        setup={setup}
        objects={objects}
        generate={generate}
        device={
          <DeviceRenderLink
            device={deviceRenderFor(ctx.projectId, setup, ctx.props?.devHooks === true)}
            setup={setup}
            inputs={deviceInputs}
          />
        }
      />
    );
  }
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
      renders={
        <RendersList
          setup={setup}
          list={rendersListFor(ctx.projectId, setup)}
          generate={generate}
        />
      }
    />
  );
}
