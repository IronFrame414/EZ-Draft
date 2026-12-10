'use client';

// EZD-1413 (S21 Layout "canvas shows the plan with the measured object highlighted and both values dimensioned";
// board S21FieldMeasReview): the selected measurement drawn over the plan: the field value dimensioned from A to B
// (cobalt), the model value under it (dashed, "dwg 36""), the difference chip in its tolerance colour, the Field /
// Model legend and the Measurement tolerance card. Positions are written straight onto the elements at mount, on a
// new selection and on camera changes, never through React state (11 rule 4). Only the Defaults link takes a pointer.
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { differenceOf, withinTolerance, type FieldMeasurementView } from '../../lib/field-measurements/types';
import { objectLabel } from '../../lib/field-measurements/label';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { PlanCanvasHandle } from '../plan/controller';
import { dimensionShapes, type DimensionShapes, type Pt } from './canvas-shapes';
import { deltaText, inchesText, selectedOf, useReviewUi, type ReviewUi } from './review-ui';
import { valueText } from './values';
import styles from './FieldMeasurements.module.css';

type Line = { setAttribute(name: string, value: string): void };
type Box = { style: { transform: string } };

export type CanvasElements = {
  field: Line;
  model: Line;
  ticks: readonly [Line, Line, Line, Line];
  dots: readonly [Line, Line];
  fieldPill: Box;
  modelPill: Box;
  chip: Box;
  labelA: Box;
  labelB: Box;
};

const r = (v: number): string => String(Math.round(v * 100) / 100);
const at = (p: Pt): string => `translate(${r(p.x)}px, ${r(p.y)}px) translate(-50%, -50%)`;

function line(el: Line, p: Pt, q: Pt): void {
  el.setAttribute('x1', r(p.x));
  el.setAttribute('y1', r(p.y));
  el.setAttribute('x2', r(q.x));
  el.setAttribute('y2', r(q.y));
}

const tick = (el: Line, p: Pt): void => line(el, { x: p.x - 6, y: p.y + 6 }, { x: p.x + 6, y: p.y - 6 });

export function writeDimension(els: CanvasElements, s: DimensionShapes): void {
  line(els.field, s.a, s.b);
  line(els.model, s.modelA, s.modelB);
  tick(els.ticks[0], s.a);
  tick(els.ticks[1], s.b);
  tick(els.ticks[2], s.modelA);
  tick(els.ticks[3], s.modelB);
  els.dots[0].setAttribute('cx', r(s.a.x));
  els.dots[0].setAttribute('cy', r(s.a.y));
  els.dots[1].setAttribute('cx', r(s.b.x));
  els.dots[1].setAttribute('cy', r(s.b.y));
  els.fieldPill.style.transform = at(s.fieldPill);
  els.modelPill.style.transform = at(s.modelPill);
  els.chip.style.transform = at(s.chip);
  els.labelA.style.transform = at({ x: s.a.x - 14, y: s.a.y - 10 });
  els.labelB.style.transform = at({ x: s.b.x + 14, y: s.b.y + 20 });
}

type Handle = Pick<PlanCanvasHandle, 'modelToScreen' | 'onCameraChange'>;

function Dimension({ m, tolerance, handle }: { m: FieldMeasurementView; tolerance: number; handle: Handle }) {
  const t = useT();
  const field = useRef<SVGLineElement>(null);
  const model = useRef<SVGLineElement>(null);
  const tickA = useRef<SVGLineElement>(null);
  const tickB = useRef<SVGLineElement>(null);
  const modelTickA = useRef<SVGLineElement>(null);
  const modelTickB = useRef<SVGLineElement>(null);
  const dotA = useRef<SVGCircleElement>(null);
  const dotB = useRef<SVGCircleElement>(null);
  const fieldPill = useRef<HTMLSpanElement>(null);
  const modelPill = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const labelA = useRef<HTMLSpanElement>(null);
  const labelB = useRef<HTMLSpanElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const { pointA, pointB } = m;
  const modelValue = m.model;

  useEffect(() => {
    const box = layer.current;
    const f = field.current;
    const mo = model.current;
    const t1 = tickA.current;
    const t2 = tickB.current;
    const t3 = modelTickA.current;
    const t4 = modelTickB.current;
    const d1 = dotA.current;
    const d2 = dotB.current;
    const fp = fieldPill.current;
    const mp = modelPill.current;
    const c = chip.current;
    const la = labelA.current;
    const lb = labelB.current;
    if (!box || !f || !mo || !t1 || !t2 || !t3 || !t4 || !d1 || !d2 || !fp || !mp || !c || !la || !lb) return;
    const els: CanvasElements = {
      field: f,
      model: mo,
      ticks: [t1, t2, t3, t4],
      dots: [d1, d2],
      fieldPill: fp,
      modelPill: mp,
      chip: c,
      labelA: la,
      labelB: lb,
    };
    const write = () => {
      const s = dimensionShapes({ pointA, pointB, model: modelValue }, (p) => handle.modelToScreen(p));
      box.hidden = s === null;
      if (s !== null) writeDimension(els, s);
    };
    write();
    return handle.onCameraChange(write);
  }, [handle, pointA.x, pointA.y, pointB.x, pointB.y, modelValue]);

  const within = withinTolerance(m, tolerance);
  return (
    <div ref={layer} className={styles.canvasDims} data-testid="field-measurement-dimension">
      <svg className={styles.canvasSvg} aria-hidden="true">
        <line ref={model} className={styles.canvasModel} data-testid="field-measurement-dim-model" />
        <line ref={modelTickA} className={styles.canvasModelTick} />
        <line ref={modelTickB} className={styles.canvasModelTick} />
        <line ref={field} className={styles.canvasField} data-testid="field-measurement-dim-field" />
        <line ref={tickA} className={styles.canvasField} />
        <line ref={tickB} className={styles.canvasField} />
        <circle ref={dotA} r={9} className={styles.canvasDot} />
        <circle ref={dotB} r={9} className={styles.canvasDot} />
      </svg>
      <span ref={labelA} className={styles.canvasPoint}>
        {t('office.field_measurements.point_a')}
      </span>
      <span ref={labelB} className={styles.canvasPoint}>
        {t('office.field_measurements.point_b')}
      </span>
      <span ref={fieldPill} className={styles.canvasFieldPill} data-testid="field-measurement-dim-field-value">
        {valueText(m, m.measured)}
      </span>
      <span ref={modelPill} className={styles.canvasModelPill} data-testid="field-measurement-dim-model-value">
        {t('office.field_measurements.canvas_model', { value: valueText(m, m.model) })}
      </span>
      <span
        ref={chip}
        className={`${styles.canvasChip} ${within ? styles.pillGreen : styles.pillAmber}`}
        data-testid="field-measurement-dim-difference"
        data-tolerance={within ? 'within' : 'outside'}
      >
        {deltaText(differenceOf(m))}
      </span>
    </div>
  );
}

export type FieldMeasurementsCanvasProps = {
  ui: ReviewUi;
  handle: Handle;
  /** The viewer may open Settings > Defaults (the tolerance card's link). */
  canManageDefaults: boolean;
};

export function FieldMeasurementsCanvas({ ui, handle, canManageDefaults }: FieldMeasurementsCanvasProps) {
  const t = useT();
  const s = useReviewUi(ui);
  if (s.load.kind !== 'ready') return null;
  const m = selectedOf(s);
  const tolerance = s.load.view.tolerance;
  const label = m === null ? null : objectLabel(m.object);
  return (
    <div className={styles.canvasLayer} data-testid="field-measurements-canvas">
      {m !== null && label !== null ? (
        <>
          <Dimension key={m.id} m={m} tolerance={tolerance} handle={handle} />
          <div className={styles.canvasLegend} data-testid="field-measurements-legend">
            <span className={styles.canvasLegendName}>{t(label.key as MessageKey, label.params)}</span>
            <span className={styles.canvasLegendItem}>
              <span className={styles.canvasLegendField} />
              {t('office.field_measurements.field')}
            </span>
            <span className={styles.canvasLegendItem}>
              <span className={styles.canvasLegendModel} />
              {t('office.field_measurements.model')}
            </span>
          </div>
        </>
      ) : null}
      <div className={styles.canvasTolerance} data-testid="field-measurements-tolerance">
        <span>{t('office.field_measurements.tolerance_label')}</span>
        <span className={styles.canvasToleranceValue}>{inchesText(tolerance)}</span>
        {canManageDefaults ? (
          <Link className={styles.link} href="/settings/defaults">
            {t('office.field_measurements.tolerance_defaults')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
