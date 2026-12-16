'use client';
// EZD-810 (S10 Place on sheet "Opens print preview at actual size on 24x36, 11x17 and phone (not in mockup), then
// places the detail on the selected sheet and creates the callout"; S10 Validation "Print preview at actual size before
// placing on a sheet"; vault/build/assumptions/EZD-810.md Settled "Print preview": "A window showing the page at true
// paper size at 100% (96 CSS px per paper inch), zoom, size tabs 24x36, 11x17, Phone, and Place. Nothing is written
// until Place; Place is one undo step"): the print preview window. It draws the page through lib/sheets/detail-sheet.ts,
// as the sheet does. Loaded with import() on the first Place on sheet, so the drawing code stays out of the detail
// page's first download (CLAUDE.md rule 11).
// EZD-2133 (a11y audit 2026-12-11 A16; AC-EZD-2133-2): the window is the shared inline dialog, so Tab stays inside it
// and closing it puts focus back on what opened it.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DetailData, Point, SheetSize } from '@ezdraft/geometry';
import { InlineDialog } from '../../a11y/InlineDialog';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import {
  PREVIEW_PAGES,
  detailPreview,
  placeDetail,
  type PlacedDetail,
  type PreviewPage,
} from '../../lib/sheets/detail-sheet';
import styles from './DetailEditor.module.css';

/** 96 CSS px per paper inch at 100% (Q-0664). */
export const PREVIEW_PX_PER_IN = 96;
/** The zoom steps, in percent; 100 is actual size. */
export const PREVIEW_ZOOMS = [25, 50, 75, 100, 150, 200] as const;

export type PlacePreviewProps = {
  id: string;
  detail: DetailData;
  /** Every detail of the project, for the free spot. */
  details: readonly PlacedDetail[];
  /** The sheet chosen in the inspector. */
  sheet: string;
  /** The permit set's paper: where Place puts the detail. */
  setSize: SheetSize;
  /** Places the detail at the spot found on the permit set's paper; called once, on Place. */
  onPlace: (placement: { sheet: string; position: Point }) => void;
  /** S10 "place on sheet: Edit model, plus project edit lock"; without it the page shows and Place is off. */
  canPlace: boolean;
  onCancel: () => void;
};

export function PlacePreview({
  id,
  detail,
  details,
  sheet,
  setSize,
  onPlace,
  canPlace,
  onCancel,
}: PlacePreviewProps) {
  const t = useT();
  const titleId = useId();
  const [page, setPage] = useState<PreviewPage>('24x36');
  const [zoom, setZoom] = useState(100);
  const place = useRef<HTMLButtonElement>(null);
  useEffect(() => place.current?.focus(), []);
  const shown = useMemo(() => detailPreview(id, detail, details, sheet, page), [id, detail, details, sheet, page]);
  const target = useMemo(() => placeDetail(id, detail, details, sheet, setSize), [id, detail, details, sheet, setSize]);
  const px = (inches: number) => inches * PREVIEW_PX_PER_IN * (zoom / 100);
  const step = (by: -1 | 1) => {
    const i = PREVIEW_ZOOMS.indexOf(zoom as (typeof PREVIEW_ZOOMS)[number]);
    const next = PREVIEW_ZOOMS[Math.min(PREVIEW_ZOOMS.length - 1, Math.max(0, i + by))];
    if (next !== undefined) setZoom(next);
  };
  const b = shown.border;
  return (
    <div className={styles.overlay}>
      <InlineDialog
        onClose={onCancel}
        className={`${styles.dialog} ${styles.previewDialog}`}
        aria-labelledby={titleId}
        data-testid="place-preview"
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {t('office.detail.preview.title')}
        </h2>
        <div className={styles.previewBar}>
          <div className={styles.segment} role="tablist" aria-label={t('office.detail.preview.size')}>
            {PREVIEW_PAGES.map((p) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={page === p}
                className={page === p ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
                onClick={() => setPage(p)}
              >
                {t(`office.detail.preview.page.${p === 'phone' ? 'phone' : p.replace('x', '_')}` as MessageKey)}
              </button>
            ))}
          </div>
          <div className={styles.previewZoom}>
            <button
              type="button"
              className={styles.secondary}
              aria-label={t('office.detail.preview.zoom_out')}
              disabled={zoom === PREVIEW_ZOOMS[0]}
              onClick={() => step(-1)}
            >
              −
            </button>
            <span data-testid="place-preview-zoom">{t('office.detail.preview.zoom', { percent: zoom })}</span>
            <button
              type="button"
              className={styles.secondary}
              aria-label={t('office.detail.preview.zoom_in')}
              disabled={zoom === PREVIEW_ZOOMS[PREVIEW_ZOOMS.length - 1]}
              onClick={() => step(1)}
            >
              +
            </button>
          </div>
        </div>
        <div className={styles.previewScroll}>
          <svg
            className={styles.previewPage}
            data-testid="place-preview-page"
            data-page={page}
            viewBox={`0 0 ${shown.width} ${shown.height}`}
            width={px(shown.width)}
            height={px(shown.height)}
            role="img"
            aria-label={t('office.detail.preview.page_label', { sheet: shown.sheet })}
          >
            <rect x={0} y={0} width={shown.width} height={shown.height} fill="#ffffff" />
            {b === null ? null : (
              <rect x={b.x} y={b.y} width={b.width} height={b.height} fill="none" stroke="#000000" strokeWidth={0.02} />
            )}
            {/* The markup is sheetSvg's: every text in it is escaped. */}
            <g dangerouslySetInnerHTML={{ __html: shown.markup }} />
          </svg>
        </div>
        <div className={styles.dialogFoot}>
          <span className={styles.fieldLabel} data-testid="place-preview-sheet">
            {t('office.detail.preview.places_on', { sheet: target.sheet })}
          </span>
          <button type="button" className={styles.secondary} onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button
            ref={place}
            type="button"
            className={styles.primary}
            data-testid="place-preview-place"
            disabled={!canPlace}
            onClick={() => {
              if (canPlace) onPlace(target);
            }}
          >
            {t('office.detail.preview.place')}
          </button>
        </div>
      </InlineDialog>
    </div>
  );
}
