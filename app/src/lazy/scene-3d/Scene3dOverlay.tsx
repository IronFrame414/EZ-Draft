'use client';
// EZD-1001a (S07 States "Empty": "Draw walls in Plan to see 3D"): over a 3D scene with no geometry on the open
// floor. Read from the scene, so it leaves with the first wall or room and comes back when the last is removed.
// EZD-1002: the scene's navigation (pointer surface, view cube with Home and Fit, hint strip) is drawn with it.
// EZD-1004: and its toolbar (Section, Flip), display mode toggle and section handle.
// EZD-1006 (S07 Permissions "Save view ... Edit model. No edit lock needed."): with the project's saved views and Edit
// model, the toolbar ends with Save view; without Edit model it is hidden (Q-0214).
// EZD-1003: the company key map (walk keys, U) for the navigation; the walk camera stands at the company's
// walk_eye_height, re-read on a defaults resync; the camera and its eye height field are drawn into the status bar's
// end (Status3d), from here so the editor entry carries none of it (11 rule 7; EZD-120c's 500,000-byte budget).
// EZD-1015: the lighter mode's warning (MemoryWarning) while it is on.
// EZD-1012: the Measure tool's drawing and keys (Measure3d), over the navigation surface.
// EZD-1007 (S07 Controls "Click object", "Right-click object"; Decision 7; vault/build/assumptions/EZD-1007.md Settled
// rows): with the session's pick (pick-3d.ts), a click on the viewport picks, a right-click or long press opens the
// object menu (Object3dMenu), and the picked object's tag is drawn above the point clicked, following the camera.
// EZD-1010: the status bar's Option item reads the current design option (option-view.ts).
// EZD-1019: the toolbar's View in AR reads the project and the routed store's model (the model the export writes).
// EZD-3071: while the place on a face tool is on (Place3d.tsx) and the viewer may edit now, a click on a wall face
// places a device instead of picking, and a press on a wall-hosted device drags it on its face.
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useDefault, type DefaultReader } from '../../editor/shared/use-default';
import type { ProjectDefaults } from '../../editor/project-defaults';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import { Measure3d } from './Measure3d';
import type { Objects } from '../../editor/model/patches';
import type { EditorFeatureContext } from '../../editor/features/types';
import { canApplyIn } from './Finish3d';
import { MemoryWarning } from './MemoryWarning';
import { Object3dMenu } from './Object3dMenu';
import { Place3d, usePlaceHandlers, usePlaceKey } from './Place3d';
import type { PlaceTool3d } from './place-tool-3d';
import { tagText, type Pick3d } from './pick-3d';
import { Navigation3d } from './Navigation3d';
import type { OptionView } from './option-view';
import type { SavedViews } from './saved-views';
import { SaveViewButton } from './SavedViews';
import type { Scene3d } from './scene';
import { Status3d } from './Status3d';
import { Toolbar3d } from './Toolbar3d';
import styles from './Scene3dOverlay.module.css';

const noSubscribe = () => () => {};
const NO_SLOT = { getState: () => ({ base: null, tool: null }) };
const findStatusEnd = () =>
  document.querySelector('[data-shell-region="status-bar"] [data-status="end"]');

// EZD-1003: the company's walk eye height (registry walk_eye_height); null while not read.
const readEyeHeight: DefaultReader<number | null> = (d) => {
  const v = d['walk_eye_height'];
  return typeof v === 'number' && v > 0 ? v : null;
};

type ObjectsSource = { getState(): { objects: Objects }; subscribe(l: () => void): () => void };

// EZD-1007: the picked object's tag at its point on the canvas (the point projected by the camera drawn now).
function Tag({ scene, pick, store }: { scene: Scene3d; pick: Pick3d; store: ObjectsSource }) {
  const t = useT();
  const state = useSyncExternalStore(pick.subscribe, pick.get, pick.get);
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const ref = useRef<HTMLParagraphElement | null>(null);
  const picked = state.picked;
  // Any camera move re-projects the tag through its element, with no React commit (11 rule 4: per-pointer-move
  // values go through refs).
  useEffect(() => {
    if (picked === null) return;
    const place = () => {
      const el = ref.current;
      if (el === null) return;
      const p = picked.point.clone().project(scene.camera);
      el.hidden = p.z > 1 || p.z < -1;
      el.style.left = `${((p.x + 1) / 2) * 100}%`;
      el.style.top = `${((1 - p.y) / 2) * 100}%`;
    };
    place();
    return scene.navigation.subscribe(place);
  }, [scene, picked]);
  // EZD-1010: an object the shown option removes has no tag.
  if (picked === null || scene.hidden.has(picked.id) || !objects.has(picked.id)) return null;
  const text = tagText(objects, picked, {
    beam: t('office.scene3d_layers.tag.beam'),
    wall: (n) =>
      n === null
        ? t('office.scene3d_layers.tag.wall_unnumbered')
        : t('office.scene3d_layers.tag.wall', { number: n }),
    aff: (height) => t('office.scene3d_layers.tag.aff', { height }),
    object: t('office.scene3d_layers.tag.object'),
  });
  return (
    <p ref={ref} className={styles.tag} data-testid="scene-3d-tag">
      {text}
    </p>
  );
}

export function Scene3dOverlay({
  scene,
  views,
  canEdit = false,
  bindings,
  defaults,
  ctx,
}: {
  scene: Scene3d;
  views?: SavedViews | null;
  canEdit?: boolean;
  bindings?: ShortcutBindings;
  defaults?: Pick<ProjectDefaults, 'get' | 'subscribe'> | null;
  // EZD-1007: the editor's feature context: the session's pick (this feature's own state), the model it reads,
  // whether Apply finish is offered, and what Edit in plan needs. Read here, not in the editor entry (11 Budgets).
  ctx?: EditorFeatureContext;
}): ReactElement {
  const t = useT();
  // With the context, the saved views, Edit model, the key map and the Defaults are read from it.
  const own = ctx?.own?.get('scene-3d') as
    | {
        pick?: Pick3d | null;
        views?: SavedViews | null;
        options?: OptionView;
        place?: PlaceTool3d | null;
      }
    | undefined;
  const pick = own?.pick ?? null;
  const place = own?.place ?? null;
  if (ctx !== undefined) {
    views = own?.views ?? null;
    canEdit = ctx.ready?.canEditModel === true;
    bindings = ctx.ready?.bindings;
    defaults = ctx.defaults;
  }
  const store = ctx?.ready?.session.store ?? null;
  const canApply = ctx !== undefined && canApplyIn(ctx);
  // Edit in plan: Plan with the object selected, and shown once Plan draws (EZD-207b showObject).
  const onEditInPlan = (id: string) => {
    const c = ctx?.ready?.controllers;
    const page = ctx?.page;
    if (!c || !page) return;
    // EZD-1022: an object on another floor (every floor shows in 3D) opens Plan on its floor.
    const level = store?.getState().objects.get(id)?.data.level;
    if (typeof level === 'string') c.floors.setOpenFloor(level);
    page.viewPressed.notify('plan');
    page.view.set('plan');
    c.selection.select([id]);
    requestAnimationFrame(() => c.plan.handle.showObject(id));
  };
  const eyeHeight = useDefault(defaults, readEyeHeight);
  useEffect(() => {
    if (eyeHeight !== null) scene.navigation.setEyeHeight(eyeHeight);
  }, [scene, eyeHeight]);
  // The status bar's end (components/shell/StatusBar.tsx), which the 3D screen leaves empty.
  const statusEnd = useSyncExternalStore(noSubscribe, findStatusEnd, () => null);
  // EZD-1008: the status bar's Target and Ridge read the routed store and the open floor.
  const controllers = ctx?.ready?.controllers;
  const statusModel = useMemo(
    () => (controllers ? { store: controllers.routed, floors: controllers.floors } : null),
    [controllers],
  );
  const projectId = ctx?.projectId;
  const ar = useMemo(
    () => (controllers && projectId ? { projectId, model: controllers.routed } : null),
    [controllers, projectId],
  );
  const empty = useSyncExternalStore(scene.subscribe, scene.isEmpty, scene.isEmpty);
  // EZD-3071: the place on a face tool's click and drag, with the editor's placing base (store, ids, status, select,
  // notices: page.deviceSlot) and the Defaults' mounting heights, read at each click.
  const chipRef = useRef<HTMLSpanElement | null>(null);
  const deviceSlot = ctx?.page?.deviceSlot;
  const placing = usePlaceHandlers(
    {
      scene,
      tool: place,
      slot: deviceSlot ?? NO_SLOT,
      mounting: () => ctx?.defaults?.get() ?? null,
      // EZD-1010: the current option's model, as the inspector and the tag read it.
      store: own?.options?.store ?? null,
    },
    ctx?.mayEdit === true && deviceSlot !== undefined,
    chipRef,
    (offset, height) => t('office.scene3d_layers.place.drag', { offset, height }),
  );
  // Its key (Shift+E) while its rail button is on.
  usePlaceKey(place, ctx?.mayEdit === true && deviceSlot !== undefined, bindings);
  // Leaving 3D turns the tool off, as it does Measure.
  useEffect(() => () => place?.set(false), [place]);
  return (
    <>
      <Navigation3d
        scene={scene}
        bindings={bindings}
        onPick={placing ? placing.onPick : pick ? pick.click : undefined}
        onMenu={pick ? pick.openMenu : undefined}
        onGrab={placing?.onGrab}
      />
      {place ? <Place3d tool={place} chipRef={chipRef} bindings={bindings} /> : null}
      <Measure3d scene={scene} bindings={bindings} />
      {pick && store ? <Tag scene={scene} pick={pick} store={own?.options?.store ?? store} /> : null}
      {pick ? (
        <Object3dMenu pick={pick} scene={scene} canApply={canApply} onEditInPlan={onEditInPlan} />
      ) : null}
      <Toolbar3d scene={scene} ar={ar} render={ar}>
        {views && canEdit ? <SaveViewButton views={views} /> : null}
      </Toolbar3d>
      <MemoryWarning scene={scene} />
      {statusEnd ? createPortal(<Status3d scene={scene} model={statusModel} options={own?.options ?? null} />, statusEnd) : null}
      {empty ? (
        <p data-testid="scene-3d-empty" className={styles.empty}>
          {t('office.scene3d.empty')}
        </p>
      ) : null}
    </>
  );
}
