// EZD-3155 (decision "Spec Q3. Layout import"; AC-EZD-3155-2, -3, -4): the layout import's states rendered in the real
// office catalog. AC-3 fixture: a rectangle with only its top and bottom written 10' (120 in.), so the two side walls
// (Wall 2, Wall 4) have no length (EZD-3152 row: "with only the two opposite sides written, the 8' sides stay
// estimated and listed as missing"). AC-4 cost: the server's worked example, $0.084, shown to the cent as $0.08. The
// page flows (Trace by hand, Retry) are browser tests in app/e2e/import-layout-states.spec.ts.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { layoutItems } from '../../lib/imports/layout-review';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { pageMessages } from '../../server/messages/page-messages';
import { LayoutReadStartLine, loadLayoutReadStart } from './LayoutReadStart';
import { LayoutReview } from './LayoutReview';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const text = (inner: string) =>
  textOf(inner).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const rectangle = (dimensions: { text: string; inches: number; wall: string }[]) =>
  layoutItems({
    corners: [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 100, y: 0 },
      { id: 'c', x: 100, y: 80 },
      { id: 'd', x: 0, y: 80 },
    ],
    walls: [
      { id: 'top', from: 'a', to: 'b' },
      { id: 'right', from: 'b', to: 'c' },
      { id: 'bottom', from: 'c', to: 'd' },
      { id: 'left', from: 'd', to: 'a' },
    ],
    openings: [],
    dimensions: dimensions.map((d) => ({ text: d.text, inches: d.inches, measures: { wall: d.wall } })),
  });

const review = (items: ReturnType<typeof layoutItems>) =>
  render(<LayoutReview projectId="p" jobId="j" layout={{ items, corrections: {}, imageUrl: null }} />);

describe('EZD-3155 missing dimensions', () => {
  it('AC-EZD-3155-3: two walls without a length open the review with a line counting 2 and both walls listed', () => {
    const html = review(
      rectangle([
        { text: "10'", inches: 120, wall: 'top' },
        { text: "10'", inches: 120, wall: 'bottom' },
      ]),
    );
    const line = elements(html, 'layout-missing-line');
    expect(line).toHaveLength(1);
    expect(attr(line[0]!.attrs, 'data-count')).toBe('2');
    expect(text(line[0]!.inner)).toBe('2 walls need a length: Wall 2, Wall 4');
    // Each is also its own item to resolve.
    expect(elements(html, 'layout-unresolved-item').map((i) => text(i.inner))).toEqual([
      'Wall 2 needs a length',
      'Wall 4 needs a length',
    ]);
  });

  it('a layout with every wall written has no line', () => {
    const html = review(
      rectangle([
        { text: "10'", inches: 120, wall: 'top' },
        { text: "8'", inches: 96, wall: 'right' },
        { text: "10'", inches: 120, wall: 'bottom' },
        { text: "8'", inches: 96, wall: 'left' },
      ]),
    );
    expect(elements(html, 'layout-missing-line')).toEqual([]);
  });

  it('the line and the failed-state messages are in the Import review page messages', () => {
    const page = pageMessages('import_review');
    for (const key of [
      'office.review.layout_missing_count',
      'office.review.layout_unreadable',
      'office.review.layout_ai_unavailable',
      'office.review.layout_trace',
      'office.review.layout_tracing',
      'error.layout_ai_key_not_set',
    ] as const) {
      expect(page[key], key).toBeDefined();
    }
  });
});

describe('EZD-3155 start of a layout read', () => {
  const noop = () => {};

  it('AC-EZD-3155-4: with See company costs the server sends the cost and one line shows it', () => {
    const html = render(<LayoutReadStartLine start={{ aiKey: 'set', costUsd: 0.084 }} onTraceByHand={noop} />);
    expect(text(elements(html, 'layout-read-cost')[0]!.inner)).toBe('Estimated cost of the read: $0.08');
  });

  it('AC-EZD-3155-4: without it the answer has no cost and nothing shows', () => {
    const html = render(<LayoutReadStartLine start={{ aiKey: 'set' }} onTraceByHand={noop} />);
    expect(textOf(html)).toBe('');
    expect(elements(html, 'layout-read-cost')).toEqual([]);
  });

  it('AC-EZD-3155-2: with no AI key the no-key message and Trace by hand show, and no cost', () => {
    const html = render(<LayoutReadStartLine start={{ aiKey: 'not_set', costUsd: 0.084 }} onTraceByHand={noop} />);
    expect(text(elements(html, 'layout-read-no-key')[0]!.inner)).toContain(
      'An AI key is needed to read the drawing. Your EZ Draft administrator can add one. You can still trace the walls by hand.',
    );
    expect(text(elements(html, 'layout-read-trace')[0]!.inner)).toBe('Trace by hand');
    expect(elements(html, 'layout-read-cost')).toEqual([]);
  });

  it('reads the start from the route, and a refused or odd answer is null', async () => {
    const answer = (status: number, body: unknown) =>
      (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    await expect(loadLayoutReadStart('p', answer(200, { aiKey: 'set' }))).resolves.toEqual({ aiKey: 'set' });
    await expect(loadLayoutReadStart('p', answer(200, { aiKey: 'maybe' }))).resolves.toBeNull();
    await expect(loadLayoutReadStart('p', answer(403, {}))).resolves.toBeNull();
  });
});
