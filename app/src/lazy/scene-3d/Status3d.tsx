'use client';
// EZD-1003 (S07 Controls "Walk": eye height "default 5'-6", company setting; editable in the status bar"; Decision 1;
// board S07ThreeD status bar "Camera Orbit · perspective · 60°"; vault/build/assumptions/EZD-1003.md Settled "Eye
// height" and wording "Eye {h}", "orthographic", "Walk"): the 3D screen's status bar end, the camera now. In Orbit it
// reads the projection and, in perspective, the field of view; in Walk it reads the eye height in a field. A length
// typed there (Enter or leaving the field) moves this session's walk camera to it; the company setting is not
// changed. Escape or a length that does not read puts the field back. Scene3dOverlay draws it into the bar's end.
import { formatLength, parseLength } from '@ezdraft/geometry';
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { Scene3d } from './scene';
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

export function Status3d({ scene }: { scene: Scene3d }): ReactElement {
  const t = useT();
  const cam = useCameraText(scene);
  return (
    // The status bar's item (components/shell/StatusBar.tsx StatusItem), drawn here with its own styles so the lazy
    // module shares no stylesheet with the editor entry.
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
  );
}
