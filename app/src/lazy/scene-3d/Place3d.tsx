'use client';
// EZD-3071 (2.5D build spec "Input and editing > Tools by view", 3D: "place on a face: click a wall face to place a
// device at its default height, then drag on the face"; AC-EZD-3071-1 to -4; vault/build/assumptions/EZD-3071.md): the
// 3D place on a face tool over the viewport, while its rail button is on.
// - The card at the bottom left chooses the kind to place (the kinds that may sit on a wall, a duplex receptacle
//   first) and says what a click and a drag do.
// - A still click on a wall face places the device there (place-on-face.ts placeOnFace) as one undo step, selects it
//   and shows the over-counter notice when the rule changed it.
// - A press on a wall-hosted device drags it on its face (no orbit while it is held): the chip under the pointer shows
//   the offset and height it will land at, in 1" steps, and the release makes the one change.
// Placing and dragging need Edit model and the edit lock (`mayEdit`); without them a click picks as with Select.
// Esc or the key map's Select key turns the tool off.
import { useCallback, useEffect, useId, useMemo, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { Raycaster, Vector2 } from 'three';
import { DEVICE_KINDS, type DeviceKind } from '@ezdraft/geometry';
import { deviceHostAllowed } from '@ezdraft/geometry/electrical';
import type { ToolBase } from '../../editor/electrical/DeviceTools';
import type { ReceiverSlot } from '../../editor/electrical/receiver-slot';
import type { ModelStore } from '../../editor/model/model-store';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import { formatInches } from '../../lib/catalog/catalog';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  keyOfEvent,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { SurfaceHandlers } from './Navigation3d';
import {
  deviceHit,
  faceDragAt,
  faceDragChange,
  placeOnFace,
  startFaceDrag,
  wallFaceHit,
  type FaceDrag,
  type Ray,
} from './place-on-face';
import { DOUBLE_CLICK_MS } from './pick-3d';
import { PLACE_ON_FACE_KEY, type PlaceTool3d } from './place-tool-3d';
import type { Scene3d } from './scene';
import touch from '../../styles/touch.module.css';
import styles from './Place3d.module.css';

/** The kinds the tool offers: every device kind that may sit on a wall, in the schema's order. */
export const WALL_DEVICE_KINDS: readonly DeviceKind[] = DEVICE_KINDS.filter((k) =>
  deviceHostAllowed(k, 'wall'),
);

type Ndc = { x: number; y: number };

// A second click this close (page pixels) and this soon is a double-click's second half (pick-3d.ts).
const SAME_SPOT_PX = 10;

function rayOf(scene: Pick<Scene3d, 'camera'>, ndc: Ndc): Ray {
  const r = new Raycaster();
  r.setFromCamera(new Vector2(ndc.x, ndc.y), scene.camera);
  const { origin, direction } = r.ray;
  return {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    dir: { x: direction.x, y: direction.y, z: direction.z },
  };
}

const eyeOf = (scene: Pick<Scene3d, 'camera'>) => {
  const p = scene.camera.position;
  return { x: p.x, y: p.y, z: p.z };
};

export type PlaceDeps = {
  scene: Pick<Scene3d, 'camera' | 'pickObjects' | 'elevationOf'>;
  tool: PlaceTool3d;
  slot: Pick<ReceiverSlot<ToolBase>, 'getState'>;
  mounting: () => Readonly<Record<string, unknown>> | null;
  /**
   * The model the 3D scene shows and edits (the current design option's, option-view.ts): read and edited here, so
   * with option B or C a place or a drag becomes that option's patch (EZD-1010 Settled "Which edits go where").
   * Without it, the placing base's store.
   */
  store?: Pick<ModelStore, 'getState' | 'applyEdit'> | null;
};

/**
 * The tool's click and drag over the 3D surface (Navigation3d's handlers), apart from React so a test drives them.
 * `onDrag` is told the place a drag would land at now, with the page point (null when no drag is shown).
 */
export function placeHandlers(
  deps: PlaceDeps,
  onDrag: (now: { offset: number; height: number; client: Ndc } | null) => void,
): Required<Pick<SurfaceHandlers, 'onPick' | 'onGrab'>> {
  let drag: { drag: FaceDrag; place: { offset: number; height: number } } | null = null;
  // The last click's time and page point: the second click of a double-click places nothing more.
  let last: { at: number; client: Ndc } | null = null;
  return {
    onPick(ndc, client, at) {
      const prev = last;
      last = { at, client };
      if (
        prev !== null &&
        at - prev.at <= DOUBLE_CLICK_MS &&
        Math.hypot(client.x - prev.client.x, client.y - prev.client.y) < SAME_SPOT_PX
      )
        return;
      const base = deps.slot.getState().base;
      if (base === null) return;
      const store = deps.store ?? base.store;
      const objects = store.getState().objects;
      const face = wallFaceHit(deps.scene.pickObjects(ndc), eyeOf(deps.scene));
      if (face === null) return;
      const level = objects.get(face.wallId)?.data.level;
      const floor = typeof level === 'string' ? (deps.scene.elevationOf(level) ?? 0) : 0;
      const placed = placeOnFace({
        objects,
        wallId: face.wallId,
        side: face.side,
        at: { x: face.point.x, y: face.point.y },
        clickHeight: face.point.z - floor,
        kind: deps.tool.kind(),
        mounting: deps.mounting(),
        newId: base.newId,
        status: base.newStatus(),
      });
      if (placed === null) {
        base.onMessage('office.ceiling.device.place_failed');
        return;
      }
      store.applyEdit([placed.change]);
      base.select([placed.change.id]);
      if (placed.message !== null) base.onMessage(placed.message.key, placed.message.params);
    },
    onGrab: {
      start(ndc, client) {
        const base = deps.slot.getState().base;
        if (base === null) return false;
        const id = deviceHit(deps.scene.pickObjects(ndc), eyeOf(deps.scene));
        if (id === null) return false;
        const d = startFaceDrag((deps.store ?? base.store).getState().objects, id, rayOf(deps.scene, ndc));
        if (d === null) return false;
        drag = { drag: d, place: { offset: d.offset, height: d.height } };
        base.select([d.deviceId]);
        onDrag({ ...drag.place, client });
        return true;
      },
      move(ndc, client) {
        if (drag === null) return;
        const place = faceDragAt(drag.drag, rayOf(deps.scene, ndc));
        if (place === null) return;
        drag.place = place;
        onDrag({ ...place, client });
      },
      end(done) {
        const now = drag;
        drag = null;
        onDrag(null);
        const base = deps.slot.getState().base;
        if (!done || now === null || base === null) return;
        const store = deps.store ?? base.store;
        const change = faceDragChange(store.getState().objects, now.drag, now.place);
        if (change !== null) store.applyEdit([change]);
      },
    },
  };
}

/**
 * The tool's key (Shift+E) while the 3D tab shows: it turns the tool on and off, as its rail button does, while the
 * button is on (`enabled`: Edit model and the edit lock); otherwise, or when the company's key map gives Shift+E
 * to a command, the key goes on as before. Taken on the window ahead of the rail's keys (capture), as Measure3d.tsx
 * takes Shift+L.
 */
export function usePlaceKey(
  tool: PlaceTool3d | null,
  enabled: boolean,
  bindings: ShortcutBindings = DEFAULT_BINDINGS,
): void {
  const taken = Object.values(bindings).includes(PLACE_ON_FACE_KEY);
  useEffect(() => {
    if (tool === null || !enabled || taken) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || keyOfEvent(e) !== PLACE_ON_FACE_KEY) return;
      tool.set(!tool.on());
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onDown, { capture: true });
    return () => window.removeEventListener('keydown', onDown, { capture: true });
  }, [tool, enabled, taken]);
}

const kindKey = (kind: string) => `office.fixtures.detail.${kind}` as MessageKey;

/**
 * The tool's surface handlers while it is on and the viewer may edit now; undefined otherwise. The handlers read the
 * latest deps when they run, and write the drag's chip through `chipRef` (chipWriter).
 */
export function usePlaceHandlers(
  deps: Omit<PlaceDeps, 'tool'> & { tool: PlaceTool3d | null },
  mayEdit: boolean,
  chipRef: { readonly current: HTMLElement | null },
  chipText: (offset: string, height: string) => string,
): ReturnType<typeof placeHandlers> | undefined {
  const { tool } = deps;
  const on = useSyncExternalStore(
    tool?.subscribe ?? noSubscribe,
    () => tool?.on() ?? false,
    () => false,
  );
  const latest = useRef({ deps, chipText });
  useEffect(() => {
    latest.current = { deps, chipText };
  });
  const made = useRef<ReturnType<typeof placeHandlers> | null>(null);
  const handlers = useCallback(() => {
    if (made.current === null) {
      const live = latest;
      made.current = placeHandlers(
        {
          get scene() {
            return live.current.deps.scene;
          },
          get tool() {
            return live.current.deps.tool!;
          },
          get slot() {
            return live.current.deps.slot;
          },
          get store() {
            return live.current.deps.store;
          },
          mounting: () => live.current.deps.mounting(),
        },
        (now) => chipWriter(chipRef, live.current.chipText)(now),
      );
    }
    return made.current;
  }, [chipRef]);
  const surface = useMemo(
    () => ({
      onPick: (ndc: Ndc, client: Ndc, at: number) => handlers().onPick(ndc, client, at),
      onGrab: {
        start: (ndc: Ndc, client: Ndc) => handlers().onGrab.start(ndc, client),
        move: (ndc: Ndc, client: Ndc) => handlers().onGrab.move(ndc, client),
        end: (done: boolean) => handlers().onGrab.end(done),
      },
    }),
    [handlers],
  );
  return on && mayEdit && tool !== null ? surface : undefined;
}

const noSubscribe = () => () => {};

/** Writes the drag's chip through its element (11 rule 4: a pointer move makes no React commit). */
export function chipWriter(
  ref: { readonly current: HTMLElement | null },
  text: (offset: string, height: string) => string,
): Parameters<typeof placeHandlers>[1] {
  return (now) => {
    const el = ref.current;
    if (el === null) return;
    el.hidden = now === null;
    if (now === null) return;
    el.style.left = `${now.client.x}px`;
    el.style.top = `${now.client.y}px`;
    el.textContent = text(formatInches(now.offset), formatInches(now.height));
  };
}

/** The tool's card (kind chooser and hint) and the drag's chip, written by chipWriter. */
export function Place3d({
  tool,
  chipRef,
  bindings = DEFAULT_BINDINGS,
}: {
  tool: PlaceTool3d;
  chipRef: { current: HTMLSpanElement | null };
  bindings?: ShortcutBindings;
}): ReactElement | null {
  const t = useT();
  const on = useSyncExternalStore(tool.subscribe, tool.on, tool.on);
  const kind = useSyncExternalStore(tool.subscribe, tool.kind, tool.kind);
  const selectId = useId();
  // Esc, or the key map's Select (V), turns the tool off, as they do Measure (Measure3d.tsx).
  const keys = useRef(bindings);
  useEffect(() => {
    keys.current = bindings;
  }, [bindings]);
  useEffect(() => {
    if (!on) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (e.key !== 'Escape' && commandForKey(keys.current, e) !== 'select') return;
      tool.set(false);
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onDown, { capture: true });
    return () => window.removeEventListener('keydown', onDown, { capture: true });
  }, [on, tool]);
  if (!on) return null;
  return (
    <>
      <div className={styles.card} data-testid="scene-3d-place">
        <label className={styles.label} htmlFor={selectId}>
          {t('office.ceiling.device.chooser')}
        </label>
        <select
          id={selectId}
          className={`${styles.select} ${touch.hitArea}`}
          data-testid="scene-3d-place-kind"
          value={kind}
          onChange={(e) => tool.setKind(e.target.value as DeviceKind)}
        >
          {WALL_DEVICE_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(kindKey(k))}
            </option>
          ))}
        </select>
        <span className={styles.hint}>{t('office.scene3d_layers.place.hint')}</span>
      </div>
      <span ref={chipRef} className={styles.chip} data-testid="scene-3d-place-chip" hidden />
    </>
  );
}
