// EZD-907 (S11 Tab: Markup, Layer row: Markup; board S11 "2 clouds · 3 pins", "Josh · 1"; AC-EZD-907-3 "every tool's
// markup is listed in the Markup tab"; vault/build/assumptions/EZD-907.md Settled "Markup tab and This project row",
// "AC tests"): the reference panel with the markup store, rendered with the reference screen's messages. One markup
// of each tool's kind is listed under its group.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../../editor/model/model-store';
import { baseObjects } from '../../editor/tools/test-utils/fixtures';
import type { Markup } from './markup';
import { createMarkupStore } from './markup-store';
import { MarkupTab } from './MarkupTab';
import { ReferencePanel } from './ReferencePanel';
import { createReferenceView } from './reference-view';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const row = (id: string, kind: Markup['kind'], extra: Partial<Markup> = {}): Markup => ({
  id,
  kind,
  geometry: { at: { x: 0, y: 0 } },
  text: null,
  number: null,
  authorId: 'u1',
  authorName: 'Josh Bishop',
  createdAt: '2026-12-03T10:00:00Z',
  ...extra,
});

async function storeWith(markups: Markup[]) {
  const fetchImpl = vi.fn(async () =>
    Response.json({ markups, canAdd: true, canEditModel: true, me: 'u1' }, { status: 200 }),
  ) as unknown as typeof fetch;
  const store = createMarkupStore('proj', fetchImpl);
  await store.load('r1');
  store.setUnits(1);
  return store;
}

const EACH = [
  row('c1', 'cloud', { geometry: { a: { x: 0, y: 0 }, b: { x: 48, y: 24 } } }),
  row('p1', 'comment', { number: 1, text: 'Hold 42" aisle to range run' }),
  row('a1', 'arrow', { geometry: { from: { x: 0, y: 0 }, to: { x: 10, y: 0 } } }),
  row('t1', 'text', { text: 'Verify in field' }),
  row('d1', 'dim', { geometry: { from: { x: 0, y: 0 }, to: { x: 41.3, y: 0 }, length: 41.3 } }),
  // The sixth kind (Settled "AC tests"): EZD-917 adds its tool; its rows are listed here.
  row('k1', 'cabinet_tag', { text: 'B1' }),
];

describe('EZD-907 Markup tab', () => {
  it("AC-EZD-907-3 every tool's markup is listed in the Markup tab, under its group", async () => {
    const store = await storeWith(EACH);
    const view = createReferenceView();
    const html = render(<MarkupTab store={store} view={view} />);
    const heads = ['Clouds', 'Comments', 'Arrows', 'Text', 'Dimensions', 'Cabinet tags'].map((h) =>
      html.indexOf(`>${h}<`),
    );
    for (const h of heads) expect(h).toBeGreaterThan(-1);
    expect(heads).toEqual([...heads].sort((a, b) => a - b));
    for (const m of EACH) {
      expect(html).toContain(`data-testid="reference-markup-row-${m.id}"`);
      expect(html).toContain(`data-testid="reference-markup-group-${m.kind}"`);
    }
    // A comment row: its number, author and text; others their kind and text; a dimension its length at 1/2".
    expect(html).toMatch(/>1<\/span><span[^>]*>Josh · Hold 42&quot; aisle to range run</);
    expect(html).toContain('>Cloud<');
    expect(html).toContain('>Arrow<');
    expect(html).toContain('>Text Verify in field<');
    expect(html).toContain(`>Dimension 3&#x27; 5 1/2&quot;<`);
    expect(html).toContain('>Cabinet tag B1<');
  });

  it('EZD-907 an empty reference reads "No markup yet"', async () => {
    const store = await storeWith([]);
    const html = render(<MarkupTab store={store} view={createReferenceView()} />);
    expect(html).toContain('No markup yet');
  });

  it('EZD-907 tabs Layers, Markup, Files; This project shows the Markup row "2 clouds · 3 pins" (board S11)', async () => {
    const store = await storeWith([
      row('c1', 'cloud'),
      row('c2', 'cloud'),
      row('p1', 'comment', { number: 1, text: 'a' }),
      row('p2', 'comment', { number: 2, text: 'b' }),
      row('p3', 'comment', { number: 3, text: 'c' }),
      row('a1', 'arrow'),
    ]);
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', []);
    const html = render(
      <ReferencePanel
        view={view}
        store={createModelStore({ objects: baseObjects() })}
        markup={store}
      />,
    );
    const tabs = ['Layers', 'Markup', 'Files'].map((x) => html.indexOf(`>${x}<`));
    for (const i of tabs) expect(i).toBeGreaterThan(-1);
    expect(tabs).toEqual([...tabs].sort((a, b) => a - b));
    expect(html).toContain('data-testid="reference-row-markup"');
    expect(html).toContain('data-testid="reference-markup-count">2 clouds · 3 pins<');
    expect(html.indexOf('reference-row-model')).toBeLessThan(html.indexOf('reference-row-markup'));
    // One of each reads singular.
    const one = await storeWith([
      row('c1', 'cloud'),
      row('p1', 'comment', { number: 1, text: 'a' }),
    ]);
    const single = render(
      <ReferencePanel
        view={view}
        store={createModelStore({ objects: baseObjects() })}
        markup={one}
      />,
    );
    expect(single).toContain('data-testid="reference-markup-count">1 cloud · 1 pin<');
  });
});

// EZD-2037 (Q-0916; AC-EZD-2037-2 "listed in the Markup tab with the other markup (as AC-EZD-907-3)";
// vault/build/assumptions/EZD-2037.md): the project's plan sketches come with the reference's list and are a last
// group, Sketches, each row "Sketch". Their geometry is the plan's model inches, so the file's units never scale it,
// the markup layer draws none of it and the reference tools cannot delete it (the Sketch tool does).
describe('EZD-2037 plan sketches in the Markup tab', () => {
  const RECT = {
    kind: 'rectangle',
    corners: [
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 48, y: 36 },
      { x: 0, y: 36 },
    ],
  };
  const SKETCH = row('s1', 'sketch', {
    geometry: { shape: RECT },
    floorId: '11111111-1111-4111-8111-111111111111',
  });

  it('AC-EZD-2037-2 a sketch is listed under Sketches, after the other markup', async () => {
    const store = await storeWith([...EACH, SKETCH]);
    const html = render(<MarkupTab store={store} view={createReferenceView()} />);
    expect(html).toContain('data-testid="reference-markup-group-sketch"');
    expect(html).toContain('data-testid="reference-markup-row-s1"');
    expect(html.indexOf('>Sketches<')).toBeGreaterThan(html.indexOf('>Cabinet tags<'));
    expect(html).toMatch(/data-testid="reference-markup-row-s1"[^>]*>(<span[^>]*>)?Sketch</);
  });

  it('AC-EZD-2037-2 a sketch keeps its model inches when the file units are set, and is not deleted here', async () => {
    const store = await storeWith([
      row('c1', 'cloud', { geometry: { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } } }),
      SKETCH,
    ]);
    // 12 inches per drawing unit (a file in feet): the cloud scales, the sketch does not.
    store.setUnits(12);
    const list = store.get().markups;
    expect(list.find((m) => m.id === 'c1')?.geometry).toEqual({
      a: { x: 12, y: 24 },
      b: { x: 36, y: 48 },
    });
    expect(list.find((m) => m.id === 's1')?.geometry).toEqual({ shape: RECT });
  });
});
