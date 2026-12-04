'use client';
// EZD-801 (S10 Layout "Inspector: detail header, Title, Scale, Sheet, warning, Keynotes, Steps, action buttons"; S10
// Controls Title input "Required", Scale toggle, Sheet select "Default A5.0", Keynotes "+ Add" "Numbers sequential",
// Keynote row, Steps list row "Prints with detail", Add step; board S10Detail; vault/build/assumptions/EZD-801.md
// Settled "Status bar ... and source badge", "View-only"): the detail inspector. Every field saves the detail on
// commit (blur or Enter), one undo step each; without `edit` every field is read-only.
// The sections below Sheet are the registry in inspector-sections.tsx.
// EZD-807 (Settled "Scale toggle options"): the Scale toggle offers the company's detail scales (`scales`), smallest
// first with NTS last; it and the canvas NTS card set the same scale.
// EZD-809: the Warnings section (inspector-sections.tsx) sits between Sheet and Keynotes, as on the board.
// Extrude to 3D (needs a closed profile, none until the shape tools) is shown off.
// EZD-810 (S10 Place on sheet; Settled "Print preview", "Placement; Sheet select"): Place on sheet opens the print
// preview (`onPlace`), in view only too (S10 "Print preview: View projects");
// the preview's Place needs Edit model. The Sheet select lists the permit set's sheets (`sheets`), A5.0 first.
import { useState } from 'react';
import { DETAIL_TITLE_MAX, type DetailData, type DetailScale } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import {
  DETAIL_SHEETS,
  badgeKey,
  offeredScales,
  oneLine,
  scaleChoices,
  scaleKey,
} from './detail-model';
import type { Legibility } from './detail-legibility';
import { INSPECTOR_SECTIONS, commitOnEnter } from './inspector-sections';
import styles from './DetailEditor.module.css';

export type DetailInspectorProps = {
  detail: DetailData;
  /** Saves the detail; absent in view only. */
  edit?: (next: DetailData) => void;
  /** EZD-807: the company's offered detail scales (Defaults detail_scales; all seven when not read yet). */
  scales?: readonly DetailScale[];
  /** EZD-809: the legibility warnings, the opened one, the Defaults permission and the dimension rounding. */
  legibility?: Legibility;
  openWarning?: { id: string } | null;
  canManageDefaults?: boolean;
  rounding?: number;
  /** EZD-810: the Sheet select's sheets, A5.0 first (the board's A5.0, A4.0 when not given). */
  sheets?: readonly string[];
  /** EZD-810: opens the print preview; absent in view only. */
  onPlace?: () => void;
};

const ALL_SCALES = offeredScales({});

export function DetailInspector({
  detail,
  edit,
  scales = ALL_SCALES,
  legibility,
  openWarning,
  canManageDefaults,
  rounding,
  sheets: sheetChoices = DETAIL_SHEETS,
  onPlace,
}: DetailInspectorProps) {
  const t = useT();
  const readOnly = edit === undefined;
  const [title, setTitle] = useState(detail.title);
  const [titleError, setTitleError] = useState(false);
  // An undo or redo shows the stored title (state adjusted while rendering, React's pattern for a changed prop).
  const [shownTitle, setShownTitle] = useState(detail.title);
  if (shownTitle !== detail.title) {
    setShownTitle(detail.title);
    setTitle(detail.title);
  }
  const commitTitle = () => {
    const next = oneLine(title).trim();
    if (next === '') {
      setTitleError(true);
      return;
    }
    setTitleError(false);
    if (next !== detail.title) edit?.({ ...detail, title: next });
  };
  const sheets = sheetChoices.includes(detail.sheet) ? sheetChoices : [...sheetChoices, detail.sheet];
  return (
    <div className={styles.inspector} data-testid="detail-inspector">
      <div className={styles.inspHead}>
        <h2 className={styles.inspTitle}>{t('office.detail.header', { n: detail.number })}</h2>
        <span className={styles.badge} data-testid="detail-badge">
          {t(badgeKey(detail))}
        </span>
      </div>
      <div className={styles.inspBody}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('office.detail.title')}</span>
          <input
            className={styles.input}
            value={title}
            readOnly={readOnly}
            required
            maxLength={DETAIL_TITLE_MAX}
            aria-invalid={titleError || undefined}
            data-testid="detail-title"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={commitOnEnter}
          />
          {titleError ? (
            <span className={styles.fieldError} role="alert">
              {t('office.detail.title_required')}
            </span>
          ) : null}
        </label>
        <div className={styles.scaleRow}>
          <div className={styles.field}>
            <span className={styles.fieldLabel} id="detail-scale-label">
              {t('office.detail.scale')}
            </span>
            <div className={styles.segment} role="radiogroup" aria-labelledby="detail-scale-label">
              {scaleChoices(detail.scale, scales).map((s: DetailScale) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={detail.scale === s}
                  disabled={readOnly}
                  className={
                    detail.scale === s ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                  }
                  onClick={() => {
                    if (detail.scale !== s) edit?.({ ...detail, scale: s });
                  }}
                >
                  {t(scaleKey(s))}
                </button>
              ))}
            </div>
          </div>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('office.detail.sheet')}</span>
            <select
              className={styles.select}
              value={detail.sheet}
              disabled={readOnly}
              data-testid="detail-sheet"
              onChange={(e) => edit?.({ ...detail, sheet: e.target.value })}
            >
              {sheets.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
        {INSPECTOR_SECTIONS.map(({ id, Section }) => (
          <Section
            key={id}
            detail={detail}
            edit={edit}
            legibility={legibility}
            openWarning={openWarning}
            canManageDefaults={canManageDefaults}
            rounding={rounding}
          />
        ))}
      </div>
      <div className={styles.inspFoot}>
        <button
          type="button"
          className={styles.secondary}
          disabled={onPlace === undefined}
          data-testid="detail-place-on-sheet"
          onClick={onPlace}
        >
          {t('office.detail.place_on_sheet')}
        </button>
        <button type="button" className={styles.primary} disabled>
          {t('office.detail.extrude')}
        </button>
      </div>
    </div>
  );
}
