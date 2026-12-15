'use client';
// EZD-801 (S10 Layout "Canvas: detail drawing; floating tool bar top left; NTS indicator card top right"; S10 Controls
// NTS indicator card "Indicator only; mirrors the inspector Scale", Callout bubble "Detail title bubble: number, sheet,
// title, scale. Generated."; S10 States Empty; board S10Detail): the detail canvas card. The drawing itself is drawn
// by the detail tools (EZD-802 on) through the editor's one renderer (Settled "How the detail canvas draws"); until
// then a detail shows its title bubble only. Without a detail it is the Empty state with "+ New detail".
// EZD-803: the card holds the detail's drawing (DetailDrawing.tsx); the shape tools draw there.
// EZD-816 (S10 Tool: Freehand pen "Hold, or toggle, to keep the raw stroke"; Settled: a "Keep raw" switch on the tool
// bar): with the Pen on, the tool bar ends with the Keep raw switch; it holds for the page (off after a reload).
// EZD-805 (S10 Tool: Dimension "Linear and angular dims, thickness and spacing"; Tool: Text "Fixed print sizes";
// Settled "Text and dimension sizes", "Dimension kinds"): with Dimension on, the tool bar ends with its kinds (Linear
// first); with Text on, with the sizes (3/32" first). Each holds for the page.
// EZD-807 (S10 NTS indicator card "mirrors the inspector Scale"; Settled "Scale toggle options": "The NTS card's
// switch sets NTS or returns to the last true scale"): with `edit` the card's switch is a button that sets NTS, or on
// NTS returns to the last true scale the detail showed here (ntsSwitched); view only it stays an indicator.
// EZD-812: the drawing gets the detail's underlay (loaded and shown or hidden by the editor).
// EZD-809: and the legibility warnings to mark (S10 Warning marker).
// EZD-2115 (AC-EZD-2115-3): the tool bar ends its tools with Pan (a drag on the canvas pans it).
import { useState, type ReactNode } from 'react';
import type { DetailData, DetailScale, LineRole, PaperSize } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { IpadDrawing } from '../../lib/profile/profile';
import { useT } from '../../lib/messages';
import { ntsSwitched, offeredScales, scaleKey } from './detail-model';
import type { HatchPick } from './detail-arrange';
import { DETAIL_TOOLS } from './detail-tools';
import { DIMENSION_KINDS, TEXT_SIZES, type DimensionKind } from './detail-annotate';
import { DetailDrawing } from './DetailDrawing';
import type { ShownUnderlay } from './detail-underlay';
import type { LegibilityWarning } from './detail-legibility';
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
  /** EZD-806: a selection asked for by a parts-list row click. */
  selectRequest?: { ids: readonly string[] } | null;
  /** EZD-805: the Defaults' detail dimension rounding, in inches. */
  rounding?: number;
  /** EZD-812: the underlay drawn under the detail (null: none, not loaded or hidden). */
  underlay?: ShownUnderlay | null;
  /** EZD-807: the company's offered detail scales (the NTS switch's way back when no true scale was seen). */
  scales?: readonly DetailScale[];
  /** EZD-809: the legibility warnings marked on the drawing; a marker click opens its warning. */
  warnings?: readonly LegibilityWarning[];
  onWarning?: (id: string) => void;
  /** EZD-1709b: the offline and save-failed banners, shown under the tool bar (S10 States Error, Offline). */
  banners?: ReactNode;
};

const ALL_SCALES = offeredScales({});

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
  selectRequest = null,
  rounding,
  underlay = null,
  scales = ALL_SCALES,
  warnings,
  onWarning,
  banners = null,
}: DetailCanvasProps) {
  const t = useT();
  // The last true scale shown, per detail (state adjusted while rendering, React's pattern for a changed prop).
  const [lastTrue, setLastTrue] = useState<{ number: number; scale: DetailScale } | null>(null);
  if (
    detail !== null &&
    detail.scale !== 'nts' &&
    (lastTrue?.number !== detail.number || lastTrue.scale !== detail.scale)
  )
    setLastTrue({ number: detail.number, scale: detail.scale });
  const [keepRaw, setKeepRaw] = useState(false);
  const [dimensionKind, setDimensionKind] = useState<DimensionKind>('linear');
  const [textSize, setTextSize] = useState<PaperSize>('3/32');
  if (detail === null) {
    return (
      <div className={styles.canvasCard} data-testid="detail-empty">
        {banners === null ? null : <div className={styles.overCard}>{banners}</div>}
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
        {/* EZD-2115 (AC-EZD-2115-3): Pan, after the drawing tools (Decision 7's order stays as it is). */}
        <button
          type="button"
          className={tool === 'pan' ? `${styles.toolBtn} ${styles.toolOn}` : styles.toolBtn}
          aria-pressed={tool === 'pan'}
          disabled={onTool === undefined}
          onClick={() => onTool?.(tool === 'pan' ? null : 'pan')}
        >
          {t('office.detail.tool.pan')}
        </button>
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
        {tool === 'dimension' && onTool !== undefined ? (
          <Picks
            label={t('office.detail.dim_kind')}
            values={DIMENSION_KINDS}
            current={dimensionKind}
            labelOf={(k) => t(`office.detail.dim_kind.${k}` as MessageKey)}
            onPick={setDimensionKind}
          />
        ) : null}
        {tool === 'text' && onTool !== undefined ? (
          <Picks
            label={t('office.detail.text_size')}
            values={TEXT_SIZES}
            current={textSize}
            labelOf={(k) => t(`office.detail.text_size.${k.replace('/', '_')}` as MessageKey)}
            onPick={setTextSize}
          />
        ) : null}
      </div>
      {banners}
      <div className={styles.ntsCard} data-testid="detail-nts">
        <span>{t('office.detail.nts')}</span>
        {edit === undefined ? (
          <span
            className={nts ? `${styles.switch} ${styles.switchOn}` : styles.switch}
            role="switch"
            aria-checked={nts}
            aria-readonly="true"
            aria-label={t('office.detail.nts')}
          />
        ) : (
          <button
            type="button"
            className={nts ? `${styles.switch} ${styles.switchOn}` : styles.switch}
            role="switch"
            aria-checked={nts}
            aria-label={t('office.detail.nts')}
            data-testid="detail-nts-switch"
            onClick={() => {
              const last = lastTrue?.number === detail.number ? lastTrue.scale : null;
              edit({ ...detail, scale: ntsSwitched(detail.scale, last, scales) });
            }}
          />
        )}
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
          selectRequest={selectRequest}
          dimensionKind={dimensionKind}
          textSize={textSize}
          rounding={rounding}
          underlay={underlay}
          warnings={warnings}
          onWarning={onWarning}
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

// EZD-805: one choice of several on the tool bar (the Dimension kinds, the Text sizes).
function Picks<T extends string>({
  label,
  values,
  current,
  labelOf,
  onPick,
}: {
  label: string;
  values: readonly T[];
  current: T;
  labelOf: (v: T) => string;
  onPick: (v: T) => void;
}) {
  return (
    <span className={styles.toolPicks} role="group" aria-label={label}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          className={current === v ? `${styles.toolBtn} ${styles.toolOn}` : styles.toolBtn}
          aria-pressed={current === v}
          onClick={() => onPick(v)}
        >
          {labelOf(v)}
        </button>
      ))}
    </span>
  );
}
