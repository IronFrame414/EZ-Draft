// EZD-3154 (AC-EZD-3154-1, -2): the layout review of a scan read as drawn to scale, in the real office catalog.
// Fixture from the acceptance criteria: 2 pixels per inch (0.5 in. per pixel), a rectangle drawn 240 x 192 pixels,
// so 120 in. (10' 0") by 96 in. (8' 0"); and the same with 10'-6" (126 in.) written on the 240-pixel wall. The
// tolerance is the company's measurement tolerance while Not set, 1/2 in. Clicking Use measured runs in
// app/e2e/import-layout-to-scale.spec.ts; here the saved pick a reload reads.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { layoutItems, type LayoutCorrection } from '../../lib/imports/layout-review';
import { DEFAULT_MEASUREMENT_TOLERANCE_IN } from '../../lib/imports/measurement-tolerance';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { LayoutReview } from './LayoutReview';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const read = (dimensions: Parameters<typeof layoutItems>[0]['dimensions']) =>
  layoutItems({
    corners: [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 240, y: 0 },
      { id: 'c', x: 240, y: 192 },
      { id: 'd', x: 0, y: 192 },
    ],
    walls: [
      { id: 'top', from: 'a', to: 'b' },
      { id: 'right', from: 'b', to: 'c' },
      { id: 'bottom', from: 'c', to: 'd' },
      { id: 'left', from: 'd', to: 'a' },
    ],
    openings: [],
    dimensions,
  });
const scale = { inchesPerPixel: 0.5, toleranceIn: DEFAULT_MEASUREMENT_TOLERANCE_IN };

const view = (items: ReturnType<typeof read>, corrections: Record<string, LayoutCorrection> = {}) =>
  render(
    <LayoutReview projectId="p" jobId="j" layout={{ items, corrections, imageUrl: null, scale }} />,
  );

const text = (inner: string) =>
  textOf(inner).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const rows = (html: string) =>
  elements(html, 'layout-wall').map((r) => ({
    source: attr(r.attrs, 'data-source'),
    length: text(elements(r.inner, 'layout-wall-length')[0]?.inner ?? ''),
    sourceText: text(elements(r.inner, 'layout-wall-source')[0]?.inner ?? ''),
  }));

describe('EZD-3154 layout review drawn to scale', () => {
  it('AC-EZD-3154-1: no written dimensions: 10\' 0" x 8\' 0", every wall Measured, nothing to resolve', () => {
    const html = view(read([]));
    expect(rows(html)).toEqual([
      { source: 'measured', length: `10' 0"`, sourceText: 'Measured' },
      { source: 'measured', length: `8' 0"`, sourceText: 'Measured' },
      { source: 'measured', length: `10' 0"`, sourceText: 'Measured' },
      { source: 'measured', length: `8' 0"`, sourceText: 'Measured' },
    ]);
    expect(elements(html, 'layout-unresolved-none')).toHaveLength(1);
    expect(elements(html, 'layout-missing-line')).toHaveLength(0);
    expect(attr(elements(html, 'layout-review')[0]!.attrs, 'data-blocked')).toBe('false');
    expect(text(html)).toContain('Drawn to scale');
  });

  it('AC-EZD-3154-2: 10\'-6" written is listed with 10\' 0" measured, and the wall uses 126 in. (10\' 6")', () => {
    const html = view(read([{ text: `10'-6"`, inches: 126, measures: { wall: 'top' } }]));
    const listed = elements(html, 'layout-mismatch');
    expect(listed).toHaveLength(1);
    expect(attr(listed[0]!.attrs, 'data-use')).toBe('written');
    expect(text(elements(listed[0]!.inner, 'layout-mismatch-text')[0]!.inner)).toBe(
      `Wall 1: written 10'-6", measured 10' 0"`,
    );
    expect(listed[0]!.inner).toMatch(/aria-pressed="true"[^>]*data-testid="layout-use-written"|data-testid="layout-use-written"[^>]*aria-pressed="true"/);
    expect(rows(html)[0]).toEqual({ source: 'written', length: `10' 6"`, sourceText: 'Written' });
    expect(attr(elements(html, 'layout-review')[0]!.attrs, 'data-blocked')).toBe('false');
  });

  it('AC-EZD-3154-2: after Use measured the wall is 10\' 0", Measured', () => {
    const items = read([{ text: `10'-6"`, inches: 126, measures: { wall: 'top' } }]);
    const html = view(items, { w1: { deleted: false, fix: { use: 'measured' } } });
    expect(attr(elements(html, 'layout-mismatch')[0]!.attrs, 'data-use')).toBe('measured');
    expect(rows(html)[0]).toEqual({ source: 'measured', length: `10' 0"`, sourceText: 'Measured' });
  });

  it('a hand sketch layout (no scale) shows Hand sketch and no scale list', () => {
    const html = render(
      <LayoutReview projectId="p" jobId="j" layout={{ items: read([]), corrections: {}, imageUrl: null }} />,
    );
    expect(elements(html, 'layout-mismatches')).toHaveLength(0);
    expect(text(html)).toContain('Hand sketch');
    expect(rows(html).every((r) => r.source === 'estimated')).toBe(true);
  });
});
