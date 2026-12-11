// EZD-1413 (S21 Layout "canvas shows the plan with the measured object highlighted and both values dimensioned"; board
// S21FieldMeasReview: the field value 36 1/4" in the cobalt pill, 'dwg 36"' under it, the +1/4" chip amber, the Field /
// Model legend, "Measurement tolerance 1/8" Defaults"; assumptions EZD-1413 Settled "Test numbers"). Static markup in
// the office messages; the positions written at a camera change follow canvas-shapes.test.ts (2 px per inch, screen
// y = 100 - 2y: the field line (0, 100) to (72.5, 100), the model line (0, 130) to (72, 130)).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FieldMeasurementView } from '../../lib/field-measurements/types';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { dimensionShapes } from './canvas-shapes';
import { FieldMeasurementsCanvas, writeDimension, type CanvasElements } from './FieldMeasurementsCanvas';
import { createReviewUi, type ScreenView } from './review-ui';

const sink: FieldMeasurementView = {
  id: 'm1',
  status: 'pending',
  objectId: '00000000-0000-4000-8000-000000000001',
  object: { kind: 'cabinet', code: 'SB36' },
  roomName: 'Kitchen',
  pointA: { x: 0, y: 0 },
  pointB: { x: 36.25, y: 0 },
  measured: 36.25,
  model: 36,
  drawing: 36,
  submittedBy: 'Luis Ortega',
  submittedAt: '2026-12-10T19:14:00Z',
  note: null,
  photoUrl: null,
  baseVersionNo: 1,
  stale: false,
  syncedAt: '2026-12-10T19:15:00Z',
  decision: null,
};

const handle = {
  modelToScreen: (p: { x: number; y: number }) => ({ x: 2 * p.x, y: 100 - 2 * p.y }),
  onCameraChange: () => () => {},
};

function html(view: Partial<ScreenView>, canManageDefaults = true): string {
  const ui = createReviewUi();
  ui.update({
    load: { kind: 'ready', view: { tolerance: 0.125, measurements: [sink], sentRooms: [], canDecide: true, ...view } },
    selectedId: 'm1',
  });
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <FieldMeasurementsCanvas ui={ui} handle={handle} canManageDefaults={canManageDefaults} />
    </MessagesProvider>,
  );
}

const text = (markup: string, testId: string) =>
  new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(markup)?.[1];

describe('EZD-1413 the selected measurement on the plan', () => {
  it('shows the field value, the model value and the difference in its tolerance colour', () => {
    const markup = html({});
    expect(text(markup, 'field-measurement-dim-field-value')).toBe('36 1/4&quot;');
    expect(text(markup, 'field-measurement-dim-model-value')).toBe('dwg 36&quot;');
    expect(text(markup, 'field-measurement-dim-difference')).toBe('+1/4&quot;');
    expect(markup).toMatch(/data-testid="field-measurement-dim-difference" data-tolerance="outside"/);
    expect(markup).toContain('>A<');
    expect(markup).toContain('>B<');
  });

  it('a difference at the tolerance is within (green)', () => {
    const markup = html({ measurements: [{ ...sink, measured: 36.125, pointB: { x: 36.125, y: 0 } }] });
    expect(text(markup, 'field-measurement-dim-difference')).toBe('+1/8&quot;');
    expect(markup).toMatch(/data-testid="field-measurement-dim-difference" data-tolerance="within"/);
  });

  it('shows the legend and the tolerance card; the Defaults link only to those who may open Defaults', () => {
    const markup = html({});
    expect(markup).toContain('Cabinet SB36');
    expect(markup).toMatch(/Field<\/span>/);
    expect(markup).toMatch(/Model<\/span>/);
    expect(markup).toContain('Measurement tolerance');
    expect(markup).toContain('>1/8&quot;<');
    expect(markup).toContain('href="/settings/defaults"');
    expect(html({}, false)).not.toContain('href="/settings/defaults"');
  });

  it('no measurement draws no dimension, and the tolerance card stays', () => {
    const markup = html({ measurements: [] });
    expect(markup).not.toContain('field-measurement-dimension');
    expect(markup).toContain('Measurement tolerance');
  });

  it('writes the lines and the pills where the shapes say', () => {
    const attrs = () => {
      const m = new Map<string, string>();
      return { setAttribute: (k: string, v: string) => void m.set(k, v), m };
    };
    const box = () => ({ style: { transform: '' } });
    const field = attrs();
    const model = attrs();
    const els: CanvasElements = {
      field,
      model,
      ticks: [attrs(), attrs(), attrs(), attrs()],
      dots: [attrs(), attrs()],
      fieldPill: box(),
      modelPill: box(),
      chip: box(),
      labelA: box(),
      labelB: box(),
    };
    writeDimension(els, dimensionShapes(sink, handle.modelToScreen)!);
    expect(Object.fromEntries(field.m)).toEqual({ x1: '0', y1: '100', x2: '72.5', y2: '100' });
    expect(Object.fromEntries(model.m)).toEqual({ x1: '0', y1: '130', x2: '72', y2: '130' });
    expect(els.fieldPill.style.transform).toBe('translate(36.25px, 86px) translate(-50%, -50%)');
    expect(els.modelPill.style.transform).toBe('translate(36px, 144px) translate(-50%, -50%)');
    expect(els.chip.style.transform).toBe('translate(112.5px, 86px) translate(-50%, -50%)');
  });
});
