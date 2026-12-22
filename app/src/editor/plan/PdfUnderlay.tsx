'use client';
// EZD-304 (S01 PDF: scale calibration "Required before tracing. Stored in source_file.scale_calibration"; 08 Imports
// "Underlay for tracing"; Q-0203 the scale can be added later): the editor reads the project's PDFs once the plan is
// up; when there is one, the pdf-underlay lazy module (pdf.js, the underlay, the no-scale banner and Set scale) loads
// and draws its part. A project with no PDF loads nothing more (11 Budgets editor download).
// EZD-3073 (2.5D build spec "Starting a model" item 2; AC-EZD-3073-2, -3): the newest underlay may also be a plan image
// (kind plan_image); its kind goes to the part, which opens it without pdf.js. With a scaled underlay drawn, the layer
// store's `underlay` is set so the Overlays section shows its Underlay row, and the row's eye shows or hides it.
// EZD-3154 (AC-EZD-3154-3): the editor loads the module through its own entry (editor-part), whose part also offers a
// plan image's Detect walls; nothing more is passed, so the editor's first load stays as it was.
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import type { ScaleCalibration } from '../../lib/imports/scale-calibration';
import type { UnderlayPdf } from '../../lazy/pdf-underlay';
import type { LayerSetting } from '../layers/layer-setting';
import type { PlanController } from './controller';

const pdfModule = lazyModule(() => import('../../lazy/pdf-underlay/editor-part'));

const noLayers = () => () => {};

// The server answers only calibrations its schema passed (listProjectPdfs), so the plan checks the shape alone and
// keeps the schema out of the editor's download (EZD-3154: a value with no number lengthIn, null too, is no scale).
const calibrationIn = (v: unknown): ScaleCalibration | null =>
  typeof (v as { lengthIn?: unknown } | null)?.lengthIn === 'number' ? (v as ScaleCalibration) : null;

async function newestPdf(projectId: string): Promise<UnderlayPdf | null> {
  // fetch sends the session cookie to this origin by default (credentials 'same-origin').
  const res = await fetch(`/api/projects/${projectId}/source-files`);
  if (res.status !== 200) return null;
  const body = (await res.json()) as { pdfs?: Record<string, unknown>[] };
  const first = Array.isArray(body.pdfs) ? body.pdfs[0] : undefined;
  if (!first || typeof first.id !== 'string' || typeof first.originalName !== 'string') return null;
  return {
    id: first.id,
    kind: first.kind === 'plan_image' ? 'plan_image' : 'pdf',
    originalName: first.originalName,
    scaleCalibration: calibrationIn(first.scaleCalibration),
  };
}

export function usePdfUnderlay(o: {
  projectId: string;
  plan: Pick<PlanController, 'setUnderlay'> | null;
  canEdit: boolean;
  /** EZD-3073: the layer store whose Underlay row shows and hides the underlay. */
  layers?: Pick<LayerSetting, 'get' | 'subscribe' | 'setUnderlay'> | null;
}): { part: ReactElement | null; refresh: () => void } {
  const { projectId, plan, canEdit, layers = null } = o;
  const shown = useSyncExternalStore(
    layers?.subscribe ?? noLayers,
    () => layers?.get().underlayEye ?? true,
    () => true,
  );
  const [pdf, setPdf] = useState<UnderlayPdf | null>(null);
  const [reads, setReads] = useState(0);
  const [mod, setMod] = useState(() => pdfModule.peek());
  const refresh = useCallback(() => setReads((n) => n + 1), []);

  useEffect(() => {
    if (plan === null) return;
    let live = true;
    newestPdf(projectId).then(
      (found) => {
        if (live) setPdf(found);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, plan, reads]);

  useEffect(() => {
    if (pdf === null || mod) return;
    let live = true;
    pdfModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [pdf, mod]);

  const drawn = plan !== null && pdf !== null && pdf.scaleCalibration !== null && mod !== undefined;
  useEffect(() => {
    if (layers === null || !drawn) return;
    layers.setUnderlay(true);
    return () => layers.setUnderlay(false);
  }, [layers, drawn]);

  const part =
    plan !== null && pdf !== null && mod ? (
      <mod.PdfUnderlayPart
        pdf={pdf}
        plan={plan}
        canEdit={canEdit}
        shown={shown}
        onSaved={(cal) => setPdf({ ...pdf, scaleCalibration: cal })}
      />
    ) : null;
  return { part, refresh };
}
