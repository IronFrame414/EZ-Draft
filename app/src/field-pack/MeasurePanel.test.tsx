// EZD-1406 (AC-EZD-1406-1 "A delta over tolerance turns amber and shows the notice"; S17 "Measurement readout",
// "Tolerance notice ... Shown only when exceeded", "Measured value field", States "Within tolerance: delta pill
// neutral, no notice" / "Over tolerance: amber delta and notice"; board S17Field; vault/build/assumptions/EZD-1406.md
// Settled "Test numbers", "Readout label", "Tolerance value", "Wording"). Static markup, as PlanPanel.test.tsx; the
// taps and typing are covered by e2e/field-pack-measure.spec.ts. Points sit on SB36's front corners, 36" apart
// (measure-test-model.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { MeasurePanel } from './MeasurePanel';
import { placeAt, type MeasurePoints } from './measure';
import { measureTargets } from './measure-targets';
import { M_FLOOR, M_ROOM, measureStored } from './measure-test-model';
import { DEFAULT_LAYERS } from './plan-layers';
import { fieldPlanData, parseObjects } from './plan/plan-drawing';
import type { FieldPackModel } from './types';

const stored = measureStored();
const MODEL: FieldPackModel = {
  objects: stored,
  finishNames: {},
  plan: fieldPlanData(stored, {}),
  measure: measureTargets(parseObjects(stored)),
};
const targets = MODEL.measure![M_FLOOR.toLowerCase()]!;
const SB36_FRONT: MeasurePoints = { a: placeAt(targets, { x: 15, y: 24 }), b: placeAt(targets, { x: 51, y: 24 }) };

const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');

function render(p: Partial<Parameters<typeof MeasurePanel>[0]> = {}, language: 'en' | 'es' = 'en'): string {
  return unescape(
    renderToStaticMarkup(
      <MessagesProvider language={language} messages={catalogFor('field', language)}>
        <MeasurePanel
          model={MODEL}
          room={M_ROOM}
          layers={DEFAULT_LAYERS}
          onToggle={() => {}}
          tolerance={0.125}
          initialPoints={SB36_FRONT}
          {...p}
        />
      </MessagesProvider>,
    ),
  );
}

const NOTICE = 'Over the 1/8" tolerance. Add a filler or confirm with office before ordering.';

describe('EZD-1406 Measure tab', () => {
  it('AC-EZD-1406-1: 36 1/4" against the drawing 36" at a 1/8" tolerance is amber with the notice', () => {
    const html = render({ initialTyped: '36 1/4"' });
    expect(html).toContain('data-testid="measure-label">Sink base · SB36 · A to B<');
    expect(html).toContain('data-testid="measure-value">36 1/4"<');
    expect(html).toMatch(/data-testid="measure-drawing">Drawing <strong>36"<\/strong>/);
    expect(html).toMatch(/data-testid="measure-delta" data-over="true">\+1\/4"</);
    expect(html).toContain('data-testid="tolerance-notice"');
    expect(html).toContain(NOTICE);
    // On the plan: the box outlined, the measured pill and the drawing value.
    expect(html).toContain('data-testid="measure-target"');
    expect(html).toContain('>dwg 36"<');
  });

  it('36 1/8" (exactly the tolerance) is within: neutral pill, no notice', () => {
    const html = render({ initialTyped: '36 1/8' });
    expect(html).toMatch(/data-testid="measure-delta" data-over="false">\+1\/8"</);
    expect(html).not.toContain('data-testid="tolerance-notice"');
    expect(html).not.toContain('Over the');
  });

  it('with nothing typed the tapped span is the measured value: 36", delta 0"', () => {
    const html = render();
    expect(html).toContain('data-testid="measure-value">36"<');
    expect(html).toMatch(/data-testid="measure-delta" data-over="false">0"</);
  });

  it('a pack stored before EZD-1406 compares at 1/2": 36 1/4" is within', () => {
    const html = render({ initialTyped: '36 1/4"', tolerance: undefined });
    expect(html).toMatch(/data-over="false">\+1\/4"</);
    expect(html).not.toContain('data-testid="tolerance-notice"');
  });

  it('a typed value Q-0561 refuses says how to type it, and the span stands', () => {
    const html = render({ initialTyped: '12 6' });
    expect(html).toContain('data-testid="measured-refused"');
    expect(html).toContain(`Use 12'6", 12' 6 1/2", 150" or 12.5'`);
    expect(html).toContain('data-testid="measure-value">36"<');
  });

  it('before two points: the hint, and the Measured field waits', () => {
    const html = render({ initialPoints: { a: null, b: null } });
    expect(html).toContain('data-state="empty"');
    expect(html).toContain('Tap two points');
    expect(html).toMatch(/<input[^>]*disabled=""[^>]*data-testid="measured-field"|<input[^>]*data-testid="measured-field"[^>]*disabled=""/);
    expect(html).not.toContain('data-testid="measure-delta"');
  });

  it('the Measured field takes any typed length (no number pad: 36 1/4" and 12\' 6" need space, / and quotes)', () => {
    const field = /<input[^>]*data-testid="measured-field"[^>]*>/.exec(render())![0];
    expect(field).toContain('type="text"');
    expect(field).not.toContain('inputmode');
  });

  it('points on two different objects read A to B', () => {
    const html = render({ initialPoints: { a: SB36_FRONT.a, b: placeAt(targets, { x: 144, y: 0 }) } });
    expect(html).toContain('data-testid="measure-label">A to B<');
    expect(html).not.toContain('data-testid="measure-target"');
  });

  it('in Spanish', () => {
    const html = render({ initialTyped: '36 1/4"' }, 'es');
    expect(html).toContain('Base de fregadero · SB36 · A a B');
    expect(html).toContain('Pasa la tolerancia de 1/8"');
    expect(html).toContain('Toca dos puntos');
  });

  it('the cabinets the plan drawing leaves out are outlined with their codes', () => {
    const html = render({ initialPoints: { a: null, b: null } });
    expect(html.match(/data-testid="measure-cabinet"/g)).toHaveLength(3);
    for (const code of ['B15', 'SB36', 'B18']) expect(html).toContain(`>${code}</text>`);
  });

  it('a pack with no drawing says so', () => {
    expect(render({ model: undefined })).toContain('data-state="no-drawing"');
  });
});

// EZD-1424 (AC-EZD-1424-1 "The Measure tab opens Field measure for the project"; S17 Tab: Measure "A Field measure
// button at the top of the tab opens 17b"; S17b Entry points; vault/build/assumptions/EZD-1424.md Settled "Button",
// "Wording": "Field measure", Spanish alongside). The tap itself is covered by e2e/field-pack-measure.spec.ts.
describe('EZD-1424 Field measure from the Measure tab', () => {
  const HREF = '/projects/3f2c1b9a-0d4e-4b7a-9c1d-2e3f4a5b6c7d/field-measure';
  const entry = (html: string) => html.match(/<a[^>]*data-testid="field-measure-entry"[^>]*>.*?<\/a>/)?.[0];

  it('AC-EZD-1424-1: the top of the tab links to the project\'s Field measure', () => {
    const html = render({ fieldMeasure: HREF });
    const a = entry(html);
    expect(a).toBeDefined();
    expect(a).toContain(`href="${HREF}"`);
    expect(a).toMatch(/>Field measure<\/a>$/);
    // At the top: before the canvas and the sheet.
    expect(html.indexOf('field-measure-entry')).toBeLessThan(html.indexOf('measure-svg'));
    expect(html.indexOf('field-measure-entry')).toBeLessThan(html.indexOf('measure-sheet'));
  });

  it('reads "Medición en obra" in Spanish', () => {
    expect(entry(render({ fieldMeasure: HREF }, 'es'))).toMatch(/>Medición en obra<\/a>$/);
  });

  it('shows on a pack with no drawing too', () => {
    const html = render({ model: undefined, fieldMeasure: HREF });
    expect(html).toContain('data-state="no-drawing"');
    expect(entry(html)).toContain(`href="${HREF}"`);
  });

  it('is hidden when the screen names no project', () => {
    expect(render()).not.toContain('field-measure-entry');
  });
});
