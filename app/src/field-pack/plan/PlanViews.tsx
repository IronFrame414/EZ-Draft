'use client';
// EZD-1405 (S17 Tab: Plan "elevations ... detail callouts" / "Tapping a detail bubble opens the detail";
// AC-EZD-1405-1; vault/build/assumptions/EZD-1405.md Settled "Detail bubbles", "Elevations"): a detail or an elevation
// opened over the Plan tab, read only: its name, Close, and the whole drawing with pan and zoom. Loaded on the first
// tap of a bubble or an elevation row (LazyPart.tsx); the worker stores it with the page, so it opens offline.
// EZD-2123 (a11y audit 2026-12-11 A2; AC-EZD-2123-1, -2): the view is built on InlineDialog, modal: focus moves to
// Close and Tab stays inside, Escape closes it, and focus goes back to the bubble or the elevation row.
import { useState, type ReactElement, type ReactNode } from 'react';
import { InlineDialog } from '../../a11y/InlineDialog';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import { lazyModule, type LazyModule } from '../../lib/lazy/lazy-module';
import { useLazy } from '../use-lazy';
import { MarkSvg, viewBoxOf, viewBoxText } from './DrawingSvg';
import type { Mark } from './marks';
import { MAX_SCALE, ZOOM_STEP, ZoomButtons } from './ZoomButtons';
import type { Box, DetailPiece } from './plan-drawing';
import styles from './PlanViews.module.css';

const NO_PIECES: readonly DetailPiece[] = [];
const detailSolidModule = lazyModule(() => import('../../lazy/detail-solid'));

/** The opened drawing: `testId` names the view (`<testId>-view`), its drawing (`-svg`) and its Close (`-view-close`). */
export function PlanView({
  title,
  subtitle,
  marks,
  box,
  testId,
  onClose,
  pieces = NO_PIECES,
  solid = detailSolidModule,
}: {
  title: string;
  subtitle: string | null;
  marks: readonly Mark[];
  box: Box;
  testId: string;
  onClose: () => void;
  // A detail's EZD-813 pieces: shown under the drawing in a small orbit viewer, read only.
  pieces?: readonly DetailPiece[];
  // Tests give the viewer's module; the app loads it (with three) when a detail has a piece.
  solid?: LazyModule<typeof import('../../lazy/detail-solid')>;
}): ReactElement {
  return (
    <ReadOnlyView
      title={title}
      subtitle={subtitle}
      testId={`${testId}-view`}
      onClose={onClose}
      below={pieces.length > 0 ? <Pieces pieces={pieces} solid={solid} /> : null}
    >
      <DrawingSvg marks={marks} box={box} label={subtitle ?? title} testId={`${testId}-svg`} />
    </ReadOnlyView>
  );
}

// The detail's 3D pieces, once their viewer (and three) has loaded; nothing while it loads or when it could not (the
// printed drawing above stays).
function Pieces({
  pieces,
  solid,
}: {
  pieces: readonly DetailPiece[];
  solid: LazyModule<typeof import('../../lazy/detail-solid')>;
}): ReactElement | null {
  const { mod } = useLazy(solid);
  return mod === undefined ? null : <mod.DetailSolid pieces={pieces} />;
}

// A detail or an elevation over the tab, read only: its name, Close, and the drawing with pan and zoom.
function ReadOnlyView({
  title,
  subtitle,
  testId,
  onClose,
  below = null,
  children,
}: {
  title: string;
  subtitle: string | null;
  testId: string;
  onClose: () => void;
  below?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const t = useT();
  return (
    <InlineDialog
      onClose={onClose}
      className={styles.view}
      aria-label={title}
      aria-labelledby={undefined}
      data-testid={testId}
      data-readonly="true"
    >
      <header className={styles.viewHeader}>
        <div className={styles.viewTitles}>
          <h2 className={styles.viewTitle}>{title}</h2>
          {subtitle ? <p className={styles.viewSubtitle}>{subtitle}</p> : null}
        </div>
        <button
          type="button"
          className={`${styles.close} ${touch.target}`}
          aria-label={t('field.plan.close')}
          data-testid={`${testId}-close`}
          onClick={onClose}
        >
          <Icon name="close" size={22} />
        </button>
      </header>
      <div className={styles.viewBody}>
        <ZoomBox>{children}</ZoomBox>
      </div>
      {below}
    </InlineDialog>
  );
}

// Pinch and the zoom buttons for a drawing that fills its box (the detail and elevation views): a CSS scale, with
// one-finger drag scrolling it.
function ZoomBox({ children }: { children: ReactNode }): ReactElement {
  const [scale, setScale] = useState(1);
  return (
    <div className={styles.zoomBox}>
      <div className={styles.zoomScroll}>
        <div className={styles.zoomInner} style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }}>
          {children}
        </div>
      </div>
      <ZoomButtons
        onIn={() => setScale((x) => Math.min(MAX_SCALE, x * ZOOM_STEP))}
        onOut={() => setScale((x) => Math.max(1, x / ZOOM_STEP))}
        styles={styles}
      />
    </div>
  );
}

/** A whole drawing, read only, fitted to its box (the detail and elevation views). */
function DrawingSvg({
  marks,
  box,
  label,
  testId,
}: {
  marks: readonly Mark[];
  box: Box;
  label: string;
  testId?: string;
}): ReactElement {
  const margin = Math.max(box.maxX - box.minX, box.maxY - box.minY) * 0.05 + 1;
  return (
    <svg
      role="img"
      aria-label={label}
      data-testid={testId}
      viewBox={viewBoxText(viewBoxOf(box, margin))}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height="100%"
    >
      {marks.map((m, i) => (
        <MarkSvg key={i} m={m} />
      ))}
    </svg>
  );
}
