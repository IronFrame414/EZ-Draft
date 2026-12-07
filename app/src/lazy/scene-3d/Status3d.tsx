'use client';
// EZD-1003 (S07 Controls "Walk": eye height "default 5'-6", company setting; editable in the status bar"; Decision 1;
// board S07ThreeD status bar "Camera Orbit · perspective · 60°"; vault/build/assumptions/EZD-1003.md Settled "Eye
// height" and wording "Eye {h}", "orthographic", "Walk"): the 3D screen's status bar end, the camera now. In Orbit it
// reads the projection and, in perspective, the field of view; in Walk it reads the eye height in a field. A length
// typed there (Enter or leaving the field) moves this session's walk camera to it; the company setting is not
// changed. Escape or a length that does not read puts the field back. Scene3dOverlay draws it into the bar's end.
// EZD-1008 (S07 Layout "Status bar adds Camera, Target, Option, Ridge, frame rate"; board S07ThreeD status bar;
// vault/build/assumptions/EZD-1008.md Settled "Status bar"): after the camera, Target (the name of the room holding the
// orbit target, "Outside rooms" otherwise), Ridge ("{ridge} · plate {plate}", only for a single-slope or vaulted target
// room) and the frame rate ("{n} fps" over the last second of movement, shown from the first reading). The frame rate is written to the bar directly, so a camera move makes no React commit (11 rule 4).
import { formatLength, parseLength } from '@ezdraft/geometry';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { FloorChoice } from '../../editor/floors/floors';
import type { ModelStore } from '../../editor/model/model-store';
import { useT } from '../../lib/messages';
import type { OptionView } from './option-view';
import type { Scene3d } from './scene';
import { createFpsMeter, targetRoom } from './status-3d';
import styles from './Navigation3d.module.css';

// The camera now as text, so the same camera is the same snapshot.
function useCameraText(scene: Scene3d): { mode: string; projection: string; fov: number; eye: number } {
  const nav = scene.navigation;
  const text = useSyncExternalStore(
    nav.subscribe,
    () => {
      const s = nav.state();
      return `${s.mode} ${s.projection} ${Math.round(s.fov)} ${s.eyeHeight}`;
    },
    () => 'orbit perspective 50 66',
  );
  const [mode = 'orbit', projection = 'perspective', fov = '50', eye = '66'] = text.split(' ');
  return { mode, projection, fov: Number(fov), eye: Number(eye) };
}

function EyeField({ scene, eye }: { scene: Scene3d; eye: number }): ReactElement {
  const t = useT();
  const shown = formatLength(eye, 2);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const read = parseLength(draft, 'positive');
    if (read.ok) scene.navigation.setEyeHeight(read.inches);
    setDraft(null);
  };
  return (
    <input
      className={styles.eye}
      type="text"
      inputMode="text"
      aria-label={t('office.scene3d_layers.cam.status.eye_height')}
      data-testid="scene-3d-eye-height"
      value={draft ?? shown}
      size={Math.max(shown.length, 4)}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(null);
        }
      }}
    />
  );
}

/** EZD-1008: the model the Target and Ridge items read: the routed store and the open floor. */
export type Status3dModel = {
  readonly store: Pick<ModelStore, 'getState' | 'subscribe'>;
  readonly floors: FloorChoice;
};

// The target room as text ("" outside every room), with its ridge and plate, so the same reading is the same snapshot.
function useTargetText(scene: Scene3d, model: Status3dModel | null): string | null {
  const nav = scene.navigation;
  const last = useRef<{ key: unknown[]; text: string } | null>(null);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const off = [nav.subscribe(onChange)];
      if (model !== null) off.push(model.store.subscribe(onChange), model.floors.subscribe(onChange));
      return () => off.forEach((f) => f());
    },
    [nav, model],
  );
  return useSyncExternalStore(
    subscribe,
    () => {
      if (model === null) return null;
      const [x = 0, y = 0] = nav.state().target;
      const objects = model.store.getState().objects;
      const chosen = model.floors.getState().chosenId;
      const key = [objects, chosen, x, y];
      if (last.current !== null && last.current.key.every((k, i) => k === key[i])) return last.current.text;
      const room = targetRoom(objects, chosen, { x, y });
      const text = JSON.stringify(room);
      last.current = { key, text };
      return text;
    },
    () => null,
  );
}

function Item({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className={styles.statusItem} data-status-item="">
      <span className={styles.statusLabel} data-status-label="">
        {label}
      </span>
      <span className={styles.statusValue} data-status-value="" data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

const NOT_SHOWN = { display: 'none' };

// The frame rate, written to the item directly on each camera move once a reading is known.
function Fps({ scene }: { scene: Scene3d }): ReactElement {
  const t = useT();
  const tRef = useRef(t);
  const item = useRef<HTMLDivElement>(null);
  const value = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  useEffect(() => {
    const meter = createFpsMeter();
    return scene.navigation.subscribe(() => {
      const n = meter.move(performance.now(), scene.framesDrawn());
      if (n === null || item.current === null || value.current === null) return;
      item.current.style.display = '';
      value.current.textContent = tRef.current('office.scene3d_layers.cam.status.fps', { n });
    });
  }, [scene]);
  return (
    // Not shown until the first reading (the item's class sets its display, so `hidden` would not hide it).
    <div
      className={styles.statusItem}
      data-status-item=""
      data-testid="scene-3d-fps-item"
      ref={item}
      style={NOT_SHOWN}
    >
      <span className={styles.statusValue} data-status-value="" data-testid="scene-3d-fps-status" ref={value} />
    </div>
  );
}

// EZD-1010 (S07 Layout "Status bar adds ... Option"; board S07ThreeD "Option B of 3"; vault/build/assumptions/EZD-1010.md
// Settled "Current option"): the option the 3D inspector selected, of its group's options; none without options.
const noChoice = () => () => {};
const NO_CHOICE = () => null;
function OptionItem({ options }: { options: OptionView | null }): ReactElement | null {
  const t = useT();
  const choice = useSyncExternalStore(
    options?.subscribe ?? noChoice,
    options?.getChoice ?? NO_CHOICE,
    NO_CHOICE,
  );
  if (choice === null || choice.group === null || choice.option === null) return null;
  return (
    <Item
      label={t('office.scene3d_layers.options.status_label')}
      value={t('office.scene3d_layers.options.status_value', {
        label: choice.option.data.label,
        n: choice.group.options.length,
      })}
      testId="scene-3d-option-status"
    />
  );
}

export function Status3d({
  scene,
  model = null,
  options = null,
}: {
  scene: Scene3d;
  model?: Status3dModel | null;
  options?: OptionView | null;
}): ReactElement {
  const t = useT();
  const cam = useCameraText(scene);
  const targetText = useTargetText(scene, model);
  const target = targetText === null ? undefined : (JSON.parse(targetText) as ReturnType<typeof targetRoom>);
  const slope = target?.slope ?? null;
  return (
    <>
      {/* The status bar's item (components/shell/StatusBar.tsx StatusItem), drawn here with its own styles so the lazy
      module shares no stylesheet with the editor entry. */}
    <div className={styles.statusItem} data-status-item="">
      <span className={styles.statusLabel} data-status-label="">
        {t('office.scene3d_layers.cam.status.camera')}
      </span>
      <span className={styles.statusValue} data-status-value="" data-testid="scene-3d-camera-status">
        {cam.mode === 'walk' ? (
          <>
            {t('office.scene3d_layers.cam.walk')} · {t('office.scene3d_layers.cam.status.eye')}{' '}
            <EyeField scene={scene} eye={cam.eye} />
          </>
        ) : cam.projection === 'ortho' ? (
          `${t('office.scene3d_layers.cam.orbit')} · ${t('office.scene3d_layers.cam.status.orthographic')}`
        ) : (
          `${t('office.scene3d_layers.cam.orbit')} · ${t('office.scene3d_layers.cam.status.perspective')} · ${cam.fov}°`
        )}
      </span>
    </div>
      {target === undefined ? null : (
        <Item
          label={t('office.scene3d_layers.cam.status.target')}
          value={target?.name ?? t('office.scene3d_layers.cam.status.outside_rooms')}
          testId="scene-3d-target-status"
        />
      )}
      <OptionItem options={options} />
      {slope === null ? null : (
        <Item
          label={t('office.scene3d_layers.cam.status.ridge')}
          value={`${formatLength(slope.ridge, 2)} · ${t('office.scene3d_layers.cam.status.plate')} ${formatLength(slope.plate, 2)}`}
          testId="scene-3d-ridge-status"
        />
      )}
      <Fps scene={scene} />
    </>
  );
}
