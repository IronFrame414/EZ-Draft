// EZD-218 (S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan left panel): the Phase section, one row
// per phase (Existing, Demo, New) with its dot, lock and eye. EZD-1916: a registered section, first.
// EZD-3037a (audit reversal 5; vault/build/assumptions/EZD-3037a.md): the Phase eyes are gone, since every phase is
// drawn together and the Demo layer's eye shows or hides demo; each row keeps its dot (the phase colour) and lock.
import type { ObjectStatus } from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import styles from '../LeftPanel.module.css';
import { LockButton } from './parts/LayerControls';
import type { LeftPanelSection, SectionContext } from './types';

const PHASE_ROWS: readonly ObjectStatus[] = ['existing', 'demo', 'new'];

const DOT: Record<ObjectStatus, string | undefined> = {
  existing: styles.dotExisting,
  demo: styles.dotDemo,
  new: styles.dotNew,
};

function PhaseSection({ layers }: SectionContext) {
  const t = useT();
  return (
    <>
      <span className={styles.lbl}>{t('office.left_panel.section.phase')}</span>
      <div className={styles.list}>
        {PHASE_ROWS.map((status) => {
          const name = t(`office.left_panel.layer.${status}`);
          return (
            <div
              key={status}
              className={styles.row}
              data-testid={`layer-row-${status}`}
            >
              <span className={`${styles.dot} ${DOT[status] ?? ''}`} data-dot={status} />
              <span className={styles.name}>{name}</span>
              <LockButton layer={status} name={name} layers={layers} />
            </div>
          );
        })}
      </div>
    </>
  );
}

export const section: LeftPanelSection = { id: 'phase', order: 100, Section: PhaseSection };
