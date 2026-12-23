// EZD-218 (S03 Decisions "The layer filter is a lock icon on each layer row"; Q-0675 (a) lock look): a layer row's
// lock and eye buttons. EZD-1916: moved from LeftPanel.tsx unchanged.
// EZD-3036: the lock is also its own part, for the model layer rows that keep their overlay lock (Plumbing,
// Dimensions).
import { Icon } from '../../../../components/icon/Icon';
import { useT } from '../../../../lib/messages';
import touch from '../../../../styles/touch.module.css';
import type { LayerId, LayerSetting } from '../../layer-setting';
import styles from '../../LeftPanel.module.css';

export function LayerControls({
  layer,
  name,
  on,
  layers,
  onEye,
}: {
  layer: LayerId;
  name: string;
  on: boolean;
  layers: LayerSetting;
  onEye: () => void;
}) {
  const t = useT();
  return (
    <>
      <LockButton layer={layer} name={name} layers={layers} />
      <button
        type="button"
        className={`${styles.icon} ${touch.target}`}
        data-testid={`layer-eye-${layer}`}
        data-on={on ? 'true' : 'false'}
        aria-pressed={on}
        aria-label={t(on ? 'office.left_panel.hide' : 'office.left_panel.show', { layer: name })}
        onClick={onEye}
      >
        <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
      </button>
    </>
  );
}

export function LockButton({
  layer,
  name,
  layers,
}: {
  layer: LayerId;
  name: string;
  layers: Pick<LayerSetting, 'get' | 'setLock'>;
}) {
  const t = useT();
  const locked = layers.get().locks[layer];
  return (
    <button
      type="button"
      className={`${styles.icon} ${locked ? styles.locked : styles.unlocked} ${touch.target}`}
      data-testid={`layer-lock-${layer}`}
      data-locked={locked ? 'true' : 'false'}
      aria-pressed={locked}
      aria-label={t(locked ? 'office.left_panel.unlock' : 'office.left_panel.lock', {
        layer: name,
      })}
      onClick={() => layers.setLock(layer, !locked)}
    >
      <Icon name={locked ? 'lock' : 'lock_open'} size={18} />
    </button>
  );
}
