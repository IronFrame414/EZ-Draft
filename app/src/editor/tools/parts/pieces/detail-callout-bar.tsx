// EZD-811 (Settled "X on the plan both places a callout (S03) and opens the editor (S10)"): the Detail callout tool's
// hint line: what a click and a drag do, and "Open details", which opens Detail mode on the last detail opened on this
// device (EZD-801's direct open) without placing. Loaded by parts/detail-callout.tsx through a lazy module.
import { appNavigate } from '../../../../lib/nav/app-navigate';
import { useT } from '../../../../lib/messages';
import touch from '../../../../styles/touch.module.css';
import { detailHref, readLastDetail } from '../../../details/detail-rail';
import styles from '../../DrawingTools.module.css';
import type { LayerPartProps } from '../types';

/** The project of the plan page this runs on (/projects/<id>), or null. */
function pageProject(): string | null {
  const m = /^\/projects\/([^/?#]+)/.exec(window.location.pathname);
  return m === null ? null : decodeURIComponent(m[1]!);
}

export function DetailCalloutHint({ ui }: LayerPartProps) {
  const t = useT();
  if (ui.tool !== 'detail-callout') return null;
  return (
    <div role="group" aria-label={t('office.tool.detail_callout')} className={styles.modeBar} data-testid="detail-callout-hint">
      <span className={styles.modeButton}>{t('office.tools.detail_callout.hint')}</span>
      <button
        type="button"
        className={`${styles.modeButton} ${touch.hitArea}`}
        onClick={() => {
          const projectId = pageProject();
          if (projectId !== null) appNavigate(detailHref(projectId, readLastDetail(projectId)));
        }}
      >
        {t('office.tools.detail_callout.open_details')}
      </button>
    </div>
  );
}
