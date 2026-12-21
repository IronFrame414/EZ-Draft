// EZD-3152 (AC-EZD-3152-1, -2, -3): the layout review rendered in the real office catalog. Fixture: the conflicting
// rectangle of EZD-3151 (opposite sides written 10' and 9') with its 8' side written, and a door on the top wall.
// Lengths in feet and inches come from the written dimensions (10' is 120 in., 8' is 96 in.). Typing, deleting and
// the refusal are browser tests in app/e2e/import-layout-review.spec.ts; here the saved corrections a reload reads.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { layoutItems, type LayoutCorrection } from '../../lib/imports/layout-review';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { LayoutReview } from './LayoutReview';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const ITEMS = layoutItems({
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
  openings: [{ kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null }],
  dimensions: [
    { text: "10'", inches: 120, measures: { wall: 'top' } },
    { text: "8'", inches: 96, measures: { wall: 'right' } },
    { text: "9'", inches: 108, measures: { wall: 'bottom' } },
  ],
});

const view = (corrections: Record<string, LayoutCorrection> = {}) =>
  render(
    <LayoutReview projectId="p" jobId="j" layout={{ items: ITEMS, corrections, imageUrl: null }} />,
  );

// The markup escapes ' and "; the text a reader sees has them back.
const text = (inner: string) =>
  textOf(inner).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const rows = (html: string) =>
  elements(html, 'layout-wall').map((r) => ({
    wall: attr(r.attrs, 'data-wall'),
    source: attr(r.attrs, 'data-source'),
    length: text(elements(r.inner, 'layout-wall-length')[0]?.inner ?? ''),
    sourceText: text(elements(r.inner, 'layout-wall-source')[0]?.inner ?? ''),
  }));

describe('EZD-3152 layout review', () => {
  it('AC-EZD-3152-1: the conflict is in the unresolved list and Confirm is blocked', () => {
    const html = view();
    expect(attr(elements(html, 'layout-review')[0]!.attrs, 'data-blocked')).toBe('true');
    const listed = elements(html, 'layout-unresolved-item');
    expect(listed.map((l) => attr(l.attrs, 'data-kind'))).toEqual(['conflict']);
    expect(text(listed[0]!.inner)).toBe("Written lengths do not close: Wall 1 (10'), Wall 3 (9')");
  });

  it('AC-EZD-3152-2: each wall shows its length in feet and inches and its source', () => {
    expect(rows(view())).toEqual([
      { wall: 'w1', source: 'written', length: `10' 0"`, sourceText: 'Written' },
      { wall: 'w2', source: 'written', length: `8' 0"`, sourceText: 'Written' },
      { wall: 'w3', source: 'written', length: `9' 0"`, sourceText: 'Written' },
      { wall: 'w4', source: 'computed', length: `8' 0"`, sourceText: 'Computed' },
    ]);
    // The canvas draws the four solved walls and the door.
    const html = view();
    expect(elements(html, 'layout-canvas-wall').map((w) => attr(w.attrs, 'data-source'))).toEqual([
      'written',
      'written',
      'written',
      'computed',
    ]);
    expect(elements(html, 'layout-canvas-opening').map((o) => attr(o.attrs, 'data-kind'))).toEqual([
      'door',
    ]);
  });

  it("AC-EZD-3152-1, -3: the saved 10' on the wall written 9' (a reload) empties the list and unblocks Confirm", () => {
    const html = view({
      w3: { deleted: false, fix: { lengthIn: 120, text: "10'" } },
      o1: { deleted: false, fix: { kind: 'window' } },
    });
    expect(attr(elements(html, 'layout-review')[0]!.attrs, 'data-blocked')).toBe('false');
    expect(elements(html, 'layout-unresolved-item')).toEqual([]);
    expect(textOf(elements(html, 'layout-unresolved-none')[0]!.inner)).toBe('Nothing to resolve');
    expect(rows(html)[2]).toEqual({ wall: 'w3', source: 'written', length: `10' 0"`, sourceText: 'Written' });
    expect(attr(elements(html, 'layout-opening')[0]!.attrs, 'data-kind')).toBe('window');
  });

  it('a saved deleted wall shows Restore and takes its door with it', () => {
    const html = view({ w1: { deleted: true, fix: null } });
    expect(rows(html)[0]!.source).toBe('deleted');
    expect(elements(html, 'layout-wall-restore')).toHaveLength(1);
    expect(attr(elements(html, 'layout-opening')[0]!.attrs, 'data-deleted')).toBe('true');
    expect(elements(html, 'layout-canvas-wall')).toHaveLength(3);
  });

  it('read-only disables every correction', () => {
    const html = render(
      <LayoutReview projectId="p" jobId="j" readOnly layout={{ items: ITEMS, corrections: {}, imageUrl: null }} />,
    );
    for (const id of ['layout-length-input', 'layout-set-length', 'layout-wall-delete', 'layout-opening-kind']) {
      for (const el of elements(html, id)) expect(attr(el.attrs, 'disabled'), id).not.toBeNull();
    }
  });
});
