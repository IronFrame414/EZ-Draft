'use client';
// EZD-304 (S01 PDF: scale calibration "Required before tracing"; 08 Imports "Underlay for tracing"; Q-0203 "a banner;
// the scale can be added later"): the plan's part for the project's newest PDF, loaded with pdf.js only when the
// project has one (11 Budgets). With a scale, page 1 is drawn under the plan for every viewer; without one, a person
// who may edit sees a banner whose Set scale opens the set-scale step on the stored original. A PDF that cannot be
// read or drawn shows nothing more (the plan works as before).
// EZD-3073 (2.5D build spec "Starting a model" item 2; AC-EZD-3073-2, -3): the newest underlay may be a plan image
// (kind plan_image), opened by the browser's decoder instead of pdf.js and drawn the same way. The Overlays section's
// Underlay eye (`shown`) takes the drawn underlay off the plan and puts it back without drawing it again.
// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-3): a plan image underlay also offers Detect walls to a person
// who may edit, in its banner: with a scale "Detect the walls of {name}", without one beside Set scale. It opens the
// Hand sketch or Drawn to scale start (LayoutDetectDialog, drawn through `detect` by the editor's entry
// editor-part.tsx, so the pages that load this module for the set-scale step alone never carry it); its Set scale goes to the set-scale step. A PDF underlay
// keeps its own wall detection in the import (server/jobs/pdf-walls/detect.ts) and gets no Detect walls here.
import { useEffect, useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { StateButton } from '../../components/states/StateButton';
import banner from '../../components/states/banner.module.css';
import type { ScaleCalibration, UnderlayQuad } from '../../lib/imports/scale-calibration';
import { useT } from '../../lib/messages';
import { openUnderlayPage, type UnderlayFileKind } from './image-page';
import { drawUnderlay, type PdfPage } from './pdf-page';
import { ScaleCalibrationDialog } from './ScaleCalibrationDialog';

export type UnderlayPdf = {
  id: string;
  /** EZD-3073: a plan PDF or a plan image; a PDF when not given. */
  kind?: UnderlayFileKind;
  originalName: string;
  scaleCalibration: ScaleCalibration | null;
};

export type PdfUnderlayPartProps = {
  pdf: UnderlayPdf;
  plan: {
    setUnderlay(u: { image: HTMLCanvasElement; corners: UnderlayQuad['corners'] } | null): void;
  };
  canEdit: boolean;
  onSaved: (cal: ScaleCalibration) => void;
  /** EZD-3073: the Underlay eye; on when not given. */
  shown?: boolean;
  /** EZD-3154: draws the Detect walls start for a plan image; no Detect walls when not given. */
  detect?: (o: {
    sourceFileId: string;
    name: string;
    hasScale: boolean;
    onSetScale: () => void;
    onClose: () => void;
  }) => ReactElement | null;
};

async function linkOf(sourceFileId: string): Promise<string> {
  const res = await fetch(`/api/source-files/${sourceFileId}/scale`, {
    credentials: 'same-origin',
  });
  if (res.status !== 200) throw new Error('pdf link');
  const body = (await res.json()) as { url?: unknown };
  if (typeof body.url !== 'string') throw new Error('pdf link');
  return body.url;
}

export function PdfUnderlayPart({
  pdf,
  plan,
  canEdit,
  onSaved,
  shown = true,
  detect: drawDetect,
}: PdfUnderlayPartProps): ReactElement | null {
  const t = useT();
  const [page, setPage] = useState<PdfPage | null>(null);
  const [opening, setOpening] = useState(false);
  const [detecting, setDetecting] = useState(false);
  // The drawn underlay, with the file and scale it was drawn for, so a new scale never shows the old drawing.
  const [made, setMade] = useState<{
    id: string;
    cal: ScaleCalibration;
    image: Awaited<ReturnType<typeof drawUnderlay>>;
  } | null>(null);
  const cal = pdf.scaleCalibration;
  const kind = pdf.kind ?? 'pdf';
  const drawn = made !== null && made.id === pdf.id && made.cal === cal ? made.image : null;

  useEffect(() => {
    if (cal === null) return;
    let live = true;
    void (async () => {
      const opened = await openUnderlayPage(await linkOf(pdf.id), kind, cal.page);
      try {
        const image = await drawUnderlay(opened, cal);
        if (live) setMade({ id: pdf.id, cal, image });
      } finally {
        await opened.close();
      }
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [pdf.id, kind, cal]);

  useEffect(() => {
    if (drawn === null || !shown) return;
    plan.setUnderlay(drawn);
    return () => plan.setUnderlay(null);
  }, [plan, drawn, shown]);

  const open = async () => {
    setOpening(true);
    try {
      setPage(await openUnderlayPage(await linkOf(pdf.id), kind));
    } catch {
      // The banner stays; Set scale can be tried again.
    }
    setOpening(false);
  };

  const dialog =
    page !== null ? (
      <ScaleCalibrationDialog
        name={pdf.originalName}
        sourceFileId={pdf.id}
        page={page}
        onDone={(saved) => {
          setPage(null);
          void page.close();
          if (saved !== null) onSaved(saved);
        }}
      />
    ) : null;

  const canDetect = canEdit && kind === 'plan_image' && drawDetect !== undefined;
  const detectButton = canDetect ? (
    <StateButton
      data-testid="layout-detect-open"
      compact
      disabled={opening}
      onClick={() => setDetecting(true)}
    >
      {t('office.pdf_scale.detect_action')}
    </StateButton>
  ) : null;
  const detect =
    canDetect && detecting
      ? drawDetect({
          sourceFileId: pdf.id,
          name: pdf.originalName,
          hasScale: cal !== null,
          onClose: () => setDetecting(false),
          onSetScale: () => {
            setDetecting(false);
            void open();
          },
        })
      : null;

  if (!canEdit) return dialog;
  if (cal !== null) {
    if (!canDetect) return dialog;
    return (
      <>
        <div role="status" data-testid="layout-detect-banner" className={banner.banner}>
          <span className={banner.icon}>
            <Icon name="straighten" size={20} />
          </span>
          <span className={banner.text}>
            {t('office.pdf_scale.detect_banner', { name: pdf.originalName })}
          </span>
          {detectButton}
        </div>
        {detect}
        {dialog}
      </>
    );
  }
  return (
    <>
      <div
        role="status"
        data-testid="pdf-scale-banner"
        className={`${banner.banner} ${banner.offline}`}
      >
        <span className={banner.icon}>
          <Icon name="straighten" size={20} />
        </span>
        <span className={banner.text}>
          {t(kind === 'plan_image' ? 'office.pdf_scale.banner_image' : 'office.pdf_scale.banner', {
            name: pdf.originalName,
          })}
        </span>
        <StateButton
          data-testid="pdf-scale-banner-set"
          compact
          disabled={opening}
          onClick={() => void open()}
        >
          {t('office.pdf_scale.banner_action')}
        </StateButton>
        {detectButton}
      </div>
      {detect}
      {dialog}
    </>
  );
}
