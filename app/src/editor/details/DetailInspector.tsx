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
// EZD-813 (AC-EZD-813-1/2; S10 Extrude to 3D; Settled "Which profile; default length", "The 3D viewer"): Extrude to 3D
// is on when the selection (`selection`) or, with nothing selected, the drawing holds one closed profile; it opens the
// extrude box with the length (the profile's part's longest measure, else blank). Extrude saves the extrusion on the
// detail (one edit); the detail's pieces show in the small 3D viewer card below the actions, view only too.
// EZD-810 (S10 Place on sheet; Settled "Print preview", "Placement; Sheet select"): Place on sheet opens the print
// preview (`onPlace`), in view only too (S10 "Print preview: View projects");
// the preview's Place needs Edit model. The Sheet select lists the permit set's sheets (`sheets`), A5.0 first.
import { useState } from 'react';
import {
  DETAIL_TITLE_MAX,
  formatDetailLength,
  parseLength,
  type DetailData,
  type DetailScale,
} from '@ezdraft/geometry';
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
import { defaultExtrudeLength, extrudeProfile, shownExtrusions, withExtrusion } from './detail-extrude';
import { DetailSolidView } from './DetailSolidView';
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
  /** EZD-813: the canvas selection (the closed profile Extrude to 3D takes). */
  selection?: readonly string[];
  /**
   * EZD-814 (Settled "S15h Open and Add": library mode has no Place, Cut, Underlay or Extrude): a company library
   * detail; no Sheet, Place on sheet or Extrude to 3D.
   */
  libraryMode?: boolean;
};

const NO_SELECTION: readonly string[] = [];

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
  selection = NO_SELECTION,
  libraryMode = false,
}: DetailInspectorProps) {
  const t = useT();
  const readOnly = edit === undefined;
  // EZD-2115: a selected annotation is no profile; only the selected shapes count.
  const profile = readOnly
    ? null
    : extrudeProfile(
        detail,
        selection.filter((id) => detail.shapes.some((s) => s.id === id)),
      );
  // EZD-813: the extrude box's length text while it is open (null: closed), and whether the typed length was refused.
  const [extrudeLength, setExtrudeLength] = useState<string | null>(null);
  const [lengthError, setLengthError] = useState(false);
  const openExtrude = () => {
    if (profile === null) return;
    const stored = detail.extrusions.find((e) => e.profileShapeId === profile.shapeId)?.length;
    const length = stored ?? defaultExtrudeLength(detail, profile);
    setLengthError(false);
    setExtrudeLength(length === null ? '' : formatDetailLength(length));
  };
  const extrude = () => {
    if (profile === null || extrudeLength === null) return;
    const typed = parseLength(extrudeLength, 'positive');
    if (!typed.ok) {
      setLengthError(true);
      return;
    }
    edit?.(withExtrusion(detail, crypto.randomUUID(), profile.shapeId, typed.inches));
    setExtrudeLength(null);
  };
  const boxOpen = extrudeLength !== null && profile !== null;
  const hasPieces = shownExtrusions(detail).length > 0;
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
          {libraryMode ? null : (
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
          )}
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
            selection={selection}
          />
        ))}
      </div>
      {libraryMode ? null : (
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
        <button
          type="button"
          className={styles.primary}
          disabled={profile === null}
          title={readOnly || profile !== null ? undefined : t('office.detail.extrude_needs_closed')}
          aria-expanded={boxOpen}
          data-testid="detail-extrude"
          onClick={openExtrude}
        >
          {t('office.detail.extrude')}
        </button>
      </div>
      )}
      {boxOpen ? (
        <div className={styles.extrudeBox} data-testid="detail-extrude-box">
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('office.detail.extrude_length')}</span>
            <input
              className={styles.input}
              value={extrudeLength}
              autoFocus
              inputMode="decimal"
              aria-invalid={lengthError || undefined}
              data-testid="detail-extrude-length"
              onChange={(e) => {
                setExtrudeLength(e.target.value);
                setLengthError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') extrude();
                if (e.key === 'Escape') setExtrudeLength(null);
              }}
            />
            {lengthError ? (
              <span className={styles.fieldError} role="alert">
                {t('office.length.refused')}
              </span>
            ) : null}
          </label>
          <div className={styles.extrudeActions}>
            <button type="button" className={styles.secondary} onClick={() => setExtrudeLength(null)}>
              {t('office.detail.extrude_cancel')}
            </button>
            <button
              type="button"
              className={styles.primary}
              data-testid="detail-extrude-confirm"
              onClick={extrude}
            >
              {t('office.detail.extrude_confirm')}
            </button>
          </div>
        </div>
      ) : null}
      {hasPieces ? <DetailSolidView detail={detail} /> : null}
    </div>
  );
}
