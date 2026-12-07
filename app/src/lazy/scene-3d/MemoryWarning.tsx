'use client';
// EZD-1015 (S07 States "Error: WebGL unavailable or out of memory (iPad Safari limits); show message and a lighter
// display mode"; Validation "Large scene on iPad: warn and offer lighter mode when memory is low"; Q-0771 "low-memory
// warning", built in the style of the nearest board with no new board; vault/build/assumptions/EZD-1015.md Settled
// "What 'lighter mode' is": "a control switches back"): while the scene's lighter mode is on, a warning card at the
// top of the 3D canvas, under the toolbar, with Full detail, which turns the lighter mode off for the session.
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { StateButton } from '../../components/states/StateButton';
import { useT } from '../../lib/messages';
import type { Scene3d } from './scene';
import styles from './MemoryWarning.module.css';

export function MemoryWarning({ scene }: { scene: Scene3d }): ReactElement | null {
  const t = useT();
  const on = useSyncExternalStore(scene.lighter.subscribe, scene.lighter.on, scene.lighter.on);
  if (!on) return null;
  return (
    <div role="alert" data-testid="scene-3d-memory" className={styles.warning}>
      <span className={styles.icon}>
        <Icon name="error" size={20} />
      </span>
      <span className={styles.text}>{t('office.scene3d_layers.memory.warning')}</span>
      <StateButton compact onClick={() => scene.lighter.set(false)}>
        {t('office.scene3d_layers.memory.full_detail')}
      </StateButton>
    </div>
  );
}
