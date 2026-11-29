// EZD-218 (S03 "Layers tab sections: Phase, Overlays, Rooms"; board S03Plan left panel): the Phase section, one row
// per phase (Existing, Demo, New) with its dot, lock and eye. EZD-1916: a registered section, first.
import type { ObjectStatus } from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import styles from '../LeftPanel.module.css';
import { LayerControls } from './parts/LayerControls';
import type { LeftPanelSection, SectionContext } from './types';

const PHASE_ROWS: readonly ObjectStatus[] = ['existing', 'demo', 'new'];

const DOT: Record<ObjectStatus, string | undefined> = {
  existing: styles.dotExisting,
  demo: styles.dotDemo,
  new: styles.dotNew,
};

function PhaseSection({ layers, eyes }: SectionContext) {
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
              className={`${styles.row} ${eyes[status] ? '' : styles.off}`}
              data-testid={`layer-row-${status}`}
            >
              <span className={`${styles.dot} ${DOT[status] ?? ''}`} data-dot={status} />
              <span className={styles.name}>{name}</span>
              <LayerControls
                layer={status}
                name={name}
                on={eyes[status]}
                layers={layers}
                onEye={() => layers.setEye(status, !eyes[status])}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

export const section: LeftPanelSection = { id: 'phase', order: 100, Section: PhaseSection };
