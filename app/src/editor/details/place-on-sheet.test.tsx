// EZD-810 (AC-EZD-810-1 "The detail appears on A5.0 with its callout after preview."; S10 Place on sheet; vault/build/
// assumptions/EZD-810.md Settled "Print preview": "the page at true paper size at 100% (96 CSS px per paper inch), zoom,
// size tabs 24x36, 11x17, Phone, and Place"; "Phone page size": 390 × 844 pt; "Placement; Sheet select": "Sheet
// select lists every permit set sheet, A5.0 first and default"). Markup in the real office catalog, English.
// Expected sizes: 24x36 landscape is 36 × 96 = 3456 by 24 × 96 = 2304 px; 11x17 is 1632 by 1056; the phone page is
// 390/72 × 96 = 520 by 844/72 × 96 = 1125.33 px. The click-through (preview, Place, A5.0) is e2e/detail-place-on-sheet.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { Objects } from '../model/patches';
import { DetailInspector } from './DetailInspector';
import { PlacePreview } from './PlacePreview';
import { detailChange, detailEdit, detailSheetChoices, permitSetSize, withPlacement } from './detail-model';
import { createModelStore } from '../model/model-store';
import { airHandler, base, floorTile } from '../../lib/sheets/trade-fixtures';

const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';
const D = '00000000-0000-4000-8000-000000000003';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const detail = (): DetailData => ({
  ...newDetailData({ number: 3, title: 'Floating shelf at range wall', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
  shapes: [{ id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
});

const placeButton = (html: string) => /<button[^>]*data-testid="detail-place-on-sheet"[^>]*>/.exec(html)?.[0] ?? '';

describe('EZD-810 Place on sheet button', () => {
  it('opens the preview with Edit model and in view only (S10 "Print preview: View projects")', () => {
    expect(placeButton(render(<DetailInspector detail={detail()} edit={() => {}} onPlace={() => {}} />))).not.toContain(
      'disabled',
    );
    expect(placeButton(render(<DetailInspector detail={detail()} onPlace={() => {}} />))).not.toContain('disabled');
    expect(placeButton(render(<DetailInspector detail={detail()} />))).toContain('disabled');
  });

  it('the Sheet select lists the sheets given, A5.0 first', () => {
    const html = render(<DetailInspector detail={detail()} edit={() => {}} sheets={['A5.0', 'A0.0', 'A1.0']} />);
    const select = /<select[^>]*data-testid="detail-sheet"[^>]*>(.*?)<\/select>/.exec(html)![1]!;
    expect([...select.matchAll(/<option[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['A5.0', 'A0.0', 'A1.0']);
  });
});

describe('EZD-810 print preview', () => {
  const preview = (canPlace = true) =>
    render(
      <PlacePreview
        id={D}
        detail={detail()}
        details={[]}
        sheet="A5.0"
        setSize="24x36"
        canPlace={canPlace}
        onPlace={() => {}}
        onCancel={() => {}}
      />,
    );

  it('opens on the 24x36 page at actual size, 96 px per paper inch, with the three size tabs and Place', () => {
    const html = preview();
    expect(html).toContain('Print preview');
    const page = /<svg[^>]*data-testid="place-preview-page"[^>]*>/.exec(html)![0];
    expect(page).toContain('data-page="24x36"');
    expect(page).toContain('width="3456"');
    expect(page).toContain('height="2304"');
    expect(page).toContain('viewBox="0 0 36 24"');
    expect([...html.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['24x36', '11x17', 'Phone']);
    expect(html).toMatch(/data-testid="place-preview-zoom">100%</);
    expect(html).toContain('Places on A5.0');
    expect(html).toMatch(/data-testid="place-preview-place"[^>]*>Place</);
  });

  it('a view-only member sees the page but Place is off (S10 "place on sheet: Edit model, plus project edit lock")', () => {
    const placeBtn = (html: string) => /<button[^>]*data-testid="place-preview-place"[^>]*>/.exec(html)![0];
    const html = preview(false);
    expect(html).toMatch(/<svg[^>]*data-testid="place-preview-page"[^>]*width="3456"/);
    expect(placeBtn(html)).toContain('disabled');
    expect(placeBtn(preview())).not.toContain('disabled');
  });

  it('draws the detail and its title bubble on the page', () => {
    const html = preview();
    expect(html).toContain(`data-object-id="${S}"`);
    for (const text of ['>3<', '>A5.0<', '>FLOATING SHELF AT RANGE WALL<']) expect(html).toContain(text);
  });
});

describe('EZD-810 detail-model helpers', () => {
  it('the Sheet select offers the permit set, A5.0 first, then the set in order (no A6.0 without the RCP box)', () => {
    expect(detailSheetChoices(new Map())).toEqual(['A5.0', 'A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'E1.0', 'E2.0', 'R1.0']);
    const placed: Objects = new Map([
      [
        D,
        {
          type: 'detail',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { ...detail(), sheet: 'A5.1', placement: { sheet: 'A5.1', position: { x: 0.5, y: 0.5 } } },
        },
      ],
    ]);
    expect(detailSheetChoices(placed).slice(0, 3)).toEqual(['A5.0', 'A5.1', 'A0.0']);
  });

  it('the Sheet select offers the trade sheets the model calls for, as the Sheets screen does (Settled "every permit set sheet")', () => {
    // EZD-738/Q-0763: a mechanical item brings M1.0 and M2.0; a tile layout brings A7.0.
    const stored = [...base, airHandler(), floorTile()];
    const objects: Objects = new Map(
      stored.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
    );
    const choices = detailSheetChoices(objects);
    expect(choices[0]).toBe('A5.0');
    for (const n of ['M1.0', 'M2.0', 'A7.0']) expect(choices).toContain(n);
    expect(choices.filter((n) => n === 'A5.0')).toHaveLength(1);
  });

  it('the permit set paper is its stored size, else 24x36', () => {
    expect(permitSetSize(new Map())).toBe('24x36');
    const small: Objects = new Map([
      [
        S,
        {
          type: 'sheet_set',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { kind: 'permit', size: '11x17' },
        },
      ],
    ]);
    expect(permitSetSize(small)).toBe('11x17');
  });
});

describe('EZD-810 Place is one undo step (Settled "Print preview")', () => {
  it('one edit stores the placement and the sheet; one undo takes both back', () => {
    const store = createModelStore({ objects: new Map() });
    store.applyEdit([detailChange(D, detail())]);
    const before = store.getState().objects.get(D)!.data as DetailData;
    expect(before.placement).toBeNull();
    const placed = withPlacement(before, { sheet: 'A5.1', position: { x: 0.5, y: 0.5 } });
    store.applyEdit([detailEdit(D, placed)!]);
    const after = store.getState().objects.get(D)!.data as DetailData;
    expect(after.placement).toEqual({ sheet: 'A5.1', position: { x: 0.5, y: 0.5 } });
    expect(after.sheet).toBe('A5.1');
    store.undo();
    const undone = store.getState().objects.get(D)!.data as DetailData;
    expect(undone.placement).toBeNull();
    expect(undone.sheet).toBe('A5.0');
  });
});
