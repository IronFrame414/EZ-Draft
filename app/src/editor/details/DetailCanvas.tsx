'use client';
// EZD-801 (S10 Layout "Canvas: detail drawing; floating tool bar top left; NTS indicator card top right"; S10 Controls
// NTS indicator card "Indicator only; mirrors the inspector Scale", Callout bubble "Detail title bubble: number, sheet,
// title, scale. Generated."; S10 States Empty; board S10Detail): the detail canvas card. The drawing itself is drawn
// by the detail tools (EZD-802 on) through the editor's one renderer (Settled "How the detail canvas draws"); until
// then a detail shows its title bubble only. Without a detail it is the Empty state with "+ New detail".
// EZD-803: the card holds the detail's drawing (DetailDrawing.tsx); the shape tools draw there.
// EZD-816 (S10 Tool: Freehand pen "Hold, or toggle, to keep the raw stroke"; Settled: a "Keep raw" switch on the tool
// bar): with the Pen on, the tool bar ends with the Keep raw switch; it holds for the page (off after a reload).
import { useState } from 'react';
import type { DetailData, LineRole } from '@ezdraft/geometry';
import type { IpadDrawing } from '../../lib/profile/profile';
import { useT } from '../../lib/messages';
import { scaleKey } from './detail-model';
import type { HatchPick } from './detail-arrange';
import { DETAIL_TOOLS } from './detail-tools';
import { DetailDrawing } from './DetailDrawing';
import styles from './DetailEditor.module.css';

export type DetailCanvasProps = {
  detail: DetailData | null;
  tool: string | null;
  /** Picks a tool; absent in view only (the tools show off). */
  onTool?: (id: string | null) => void;
  /** "+ New detail" in the Empty state; absent in view only. */
  onNew?: () => void;
  /** EZD-803: the line role new shapes take (the left panel's Line role row). */
  role?: LineRole;
  /** EZD-803: saves a drawn or edited detail; absent in view only. */
  edit?: (next: DetailData) => void;
  /** EZD-816: the viewer's iPad drawing setting (Pencil only: a touch never draws with the Pen). */
  ipadDrawing?: IpadDrawing;
  /** EZD-808: the layer picked in the Layers tab (new shapes go on it). */
  activeLayer?: string | null;
  /** EZD-804: the hatch the Hatch tool fills with, and the selection reported up. */
  hatch?: HatchPick;
  onSelection?: (ids: readonly string[]) => void;
};

export function DetailCanvas({
  detail,
  tool,
  onTool,
  onNew,
  role = 'cut',
  edit,
  ipadDrawing,
  activeLayer = null,
  hatch,
  onSelection,
}: DetailCanvasProps) {
  const t = useT();
  const [keepRaw, setKeepRaw] = useState(false);
  if (detail === null) {
    return (
      <div className={styles.canvasCard} data-testid="detail-empty">
        <div className={styles.empty}>
          <p>{t('office.detail.empty')}</p>
          {onNew === undefined ? null : (
            <button type="button" className={styles.primary} onClick={onNew}>
              {t('office.detail.new_detail_button')}
            </button>
          )}
        </div>
      </div>
    );
  }
  const nts = detail.scale === 'nts';
  return (
    <div className={styles.canvasArea} data-testid="detail-canvas">
      <div className={styles.toolbar} role="toolbar" aria-label={t('office.detail.tools')}>
        {DETAIL_TOOLS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={tool === d.id ? `${styles.toolBtn} ${styles.toolOn}` : styles.toolBtn}
            aria-pressed={tool === d.id}
            disabled={onTool === undefined}
            onClick={() => onTool?.(tool === d.id ? null : d.id)}
          >
            {t(d.label)}
          </button>
        ))}
        {tool === 'pen' && onTool !== undefined ? (
          <button
            type="button"
            role="switch"
            aria-checked={keepRaw}
            className={styles.keepRaw}
            onClick={() => setKeepRaw((v) => !v)}
          >
            <span>{t('office.detail.pen.keep_raw')}</span>
            <span
              className={keepRaw ? `${styles.switch} ${styles.switchOn}` : styles.switch}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>
      <div className={styles.ntsCard} data-testid="detail-nts">
        <span>{t('office.detail.nts')}</span>
        <span
          className={nts ? `${styles.switch} ${styles.switchOn}` : styles.switch}
          role="switch"
          aria-checked={nts}
          aria-readonly="true"
          aria-label={t('office.detail.nts')}
        />
      </div>
      <div className={styles.canvasCard}>
        <DetailDrawing
          detail={detail}
          tool={tool}
          role={role}
          edit={edit}
          keepRaw={keepRaw}
          ipadDrawing={ipadDrawing}
          activeLayer={activeLayer}
          hatch={hatch}
          onSelection={onSelection}
          onToolOff={onTool === undefined ? undefined : () => onTool(null)}
        />
        <div className={styles.titleBubble} data-testid="detail-title-bubble">
          <span className={styles.callout} aria-hidden="true">
            <span>{detail.number}</span>
            <span className={styles.calloutSheet}>{detail.sheet}</span>
          </span>
          <span className={styles.bubbleText}>
            <span className={styles.bubbleTitle}>{detail.title}</span>
            <span className={styles.bubbleScale}>
              {t('office.detail.scale_line', { scale: t(scaleKey(detail.scale)) })}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
