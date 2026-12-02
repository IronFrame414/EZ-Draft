'use client';
// EZD-902 (S03 "Overlay: Architect DXF (REF, eye)"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"):
// the Overlays section's Architect DXF row: its name, the REF tag and an eye (no lock: the reference is always read
// only). It lives in the reference module, so its words (screen "reference") never reach the editor's first load;
// the section draws it once the module is in (editor/layers/sections/overlays.tsx).
import type { ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { LayerSetting } from '../../editor/layers/layer-setting';
import styles from '../../editor/layers/LeftPanel.module.css';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';

export function ReferenceOverlayRow({
  layers,
  on,
}: {
  layers: Pick<LayerSetting, 'setReferenceEye'>;
  on: boolean;
}): ReactElement {
  const t = useT();
  const name = t('office.reference.overlay');
  return (
    <div className={`${styles.row} ${on ? '' : styles.off}`} data-testid="layer-row-reference">
      <Icon name="layers" size={18} />
      <span className={styles.name}>{name}</span>
      <span className={styles.tag}>{t('office.reference.ref_tag')}</span>
      <button
        type="button"
        className={`${styles.icon} ${touch.target}`}
        data-testid="layer-eye-reference"
        data-on={on ? 'true' : 'false'}
        aria-pressed={on}
        aria-label={t(on ? 'office.left_panel.hide' : 'office.left_panel.show', { layer: name })}
        onClick={() => layers.setReferenceEye(!on)}
      >
        <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
      </button>
    </div>
  );
}
