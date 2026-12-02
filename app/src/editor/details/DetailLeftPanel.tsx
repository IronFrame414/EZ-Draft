'use client';
// EZD-801 (S10 Layout "Left panel: Parts / Layers / Library tabs"; board S10Detail): the detail editor's left panel,
// the tab row and the open tab. The tabs themselves are the registry in left-tabs.tsx.
import { useT } from '../../lib/messages';
import { LEFT_TABS, type DetailLeftPanelProps } from './left-tabs';
import styles from './DetailEditor.module.css';

export type { DetailLeftPanelProps, LeftTab } from './left-tabs';

export function DetailLeftPanel(p: DetailLeftPanelProps) {
  const t = useT();
  return (
    <div className={styles.panel} data-testid="detail-left-panel">
      <div className={styles.tabs} role="tablist">
        {LEFT_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={p.tab === id}
            className={p.tab === id ? `${styles.seg} ${styles.segOn}` : styles.seg}
            onClick={() => p.onTab(id)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className={styles.panelBody} role="tabpanel">
        {LEFT_TABS.map(({ id, Panel }) => (p.tab === id ? <Panel key={id} {...p} /> : null))}
      </div>
    </div>
  );
}
