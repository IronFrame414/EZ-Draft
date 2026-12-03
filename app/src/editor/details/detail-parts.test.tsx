// EZD-806 (AC-EZD-806-1 "An added part appears in the list with qty."; S10 Part row "Click selects the part on the
// canvas. Shows name, size note, qty." / "'ex.' qty means existing"; vault/build/assumptions/EZD-806.md Settled "Part
// fields": qty a whole number ≥ 1 or existing, selected shapes become the part's shapes, a row click selects them).
// The row click on a real canvas is covered in app/e2e/detail-parts.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { detailDataSchema, newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailLeftPanel } from './DetailLeftPanel';
import { partShapes, withLibraryPart, withPartExisting, withPartQty } from './detail-model';

const L1 = '22222222-2222-4222-8222-222222222222';
const ROD = '44444444-4444-4444-8444-444444444444';
const BOARD = '44444444-4444-4444-8444-444444444445';
const LIB = '55555555-5555-4555-8555-555555555555';
const LIB2 = '55555555-5555-4555-8555-555555555556';
const S1 = '66666666-6666-4666-8666-666666666661';
const S2 = '66666666-6666-4666-8666-666666666662';
const TEXT = '77777777-7777-4777-8777-777777777777';

const base = (): DetailData => {
  const d = newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: 'nts',
    start: 'parts',
    layerId: L1,
    layerName: 'Layer 1',
  });
  return {
    ...d,
    shapes: [
      { id: S1, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 0 }, b: { x: 11, y: 0 } },
      { id: S2, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 1 }, b: { x: 11, y: 1 } },
    ],
    texts: [
      { id: TEXT, position: { x: 2, y: 4 }, text: 'STEEL ROD', paperSize: '3/32', layer: L1 },
    ],
  };
};

// The board's rows: Steel rod, 1/2" dia (11" · welded to plate, qty 3) and Gypsum board (1/2", ex.).
const withRows = (): DetailData => {
  let d = withLibraryPart(base(), ROD, { id: LIB, name: 'Steel rod, 1/2" dia', size: '11"' }, [S1]);
  d = withPartQty(d, ROD, '3')!;
  d = withLibraryPart(d, BOARD, { id: LIB2, name: 'Gypsum board', size: '1/2"' });
  return withPartExisting(d, BOARD, true)!;
};

const panel = (
  detail: DetailData,
  o: { edit: boolean; picked?: string | null; selection?: readonly string[] },
) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <DetailLeftPanel
        tab="parts"
        onTab={() => {}}
        detail={detail}
        details={[]}
        library={[]}
        currentId={null}
        onOpen={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'wood', libraryHatchId: null }}
        onHatch={() => {}}
        libraryParts={[]}
        edit={o.edit ? () => {} : undefined}
        selection={o.selection ?? []}
        pickedPart={o.picked ?? null}
        onPickPart={() => {}}
      />
    </MessagesProvider>,
  );

const rows = (html: string) => html.split('data-testid="detail-part-row"').slice(1);

describe('EZD-806 Parts', () => {
  it('AC-EZD-806-1: an added part appears in the list with its name, size and qty 1', () => {
    const d = withLibraryPart(base(), ROD, { id: LIB, name: 'Lag screw', size: '5/16 × 3' });
    const [row] = rows(panel(d, { edit: true }));
    expect(row).toContain('Lag screw');
    expect(row).toContain('5/16 × 3');
    expect(row).toContain('data-testid="detail-part-qty">1<');
  });

  it('shows each row\'s qty, and "ex." for an existing part', () => {
    const [rod, board] = rows(panel(withRows(), { edit: false }));
    expect(rod).toContain('data-testid="detail-part-qty">3<');
    expect(board).toContain('data-testid="detail-part-qty">ex.<');
    expect(detailDataSchema.safeParse(withRows()).success).toBe(true);
  });

  it('Add part links the selected shapes to the new part, and only shapes (a selected text is not linked)', () => {
    const d = withLibraryPart(base(), ROD, { id: LIB, name: 'Steel rod, 1/2" dia', size: '11"' }, [
      S1,
      TEXT,
      S2,
      S1,
    ]);
    expect(d.parts[0].shapeIds).toEqual([S1, S2]);
    expect(detailDataSchema.safeParse(d).success).toBe(true);
  });

  it("a row click selects the part's shapes still drawn", () => {
    const d = withRows();
    expect(partShapes(d, ROD)).toEqual([S1]);
    expect(partShapes(d, BOARD)).toEqual([]);
    expect(partShapes({ ...d, shapes: d.shapes.filter((s) => s.id !== S1) }, ROD)).toEqual([]);
    // A hidden or locked layer's shapes are not selected (a canvas click cannot pick them either).
    const hidden = { ...d, layers: d.layers.map((l) => ({ ...l, visible: false })) };
    expect(partShapes(hidden, ROD)).toEqual([]);
    const locked = { ...d, layers: d.layers.map((l) => ({ ...l, locked: true })) };
    expect(partShapes(locked, ROD)).toEqual([]);
  });

  it('qty takes a whole number from 1 to 100000 and refuses anything else', () => {
    const d = withRows();
    expect(withPartQty(d, ROD, ' 6 ')!.parts[0].qty).toBe(6);
    expect(withPartQty(d, ROD, '100000')!.parts[0].qty).toBe(100000);
    for (const bad of ['', '0', '-2', '1.5', '1/2', 'two', '100001']) {
      expect(withPartQty(d, ROD, bad)).toBeNull();
    }
    // The same qty is no change.
    expect(withPartQty(d, ROD, '3')).toBeNull();
  });

  it('"ex." marks a part existing and keeps its qty for when it is new again', () => {
    const d = withPartExisting(withRows(), ROD, true)!;
    expect(d.parts[0]).toMatchObject({ existing: true, qty: 3 });
    expect(withPartExisting(d, ROD, false)!.parts[0]).toMatchObject({ existing: false, qty: 3 });
    expect(withPartExisting(d, ROD, true)).toBeNull();
  });

  it('the picked row is tinted and, when the detail can be edited, shows its qty to type and the "ex." mark', () => {
    const [rod, board] = rows(panel(withRows(), { edit: true, picked: ROD, selection: [S1] }));
    expect(rod).toContain('aria-pressed="true"');
    expect(rod).toContain('data-testid="detail-part-qty-input"');
    expect(rod).toContain('value="3"');
    expect(rod).toContain('aria-label="Qty of Steel rod, 1/2&quot; dia"');
    expect(rod).toContain('type="checkbox"');
    expect(board).toContain('aria-pressed="false"');
    expect(board).not.toContain('detail-part-qty-input');
  });

  it('a picked row is no longer tinted once the canvas selection changes', () => {
    const [rod] = rows(panel(withRows(), { edit: true, picked: ROD, selection: [S2] }));
    expect(rod).toContain('aria-pressed="false"');
    expect(rod).not.toContain('detail-part-qty-input');
  });

  it('in view only the picked row shows its qty and no field to type', () => {
    const [rod] = rows(panel(withRows(), { edit: false, picked: ROD, selection: [S1] }));
    expect(rod).toContain('aria-pressed="true"');
    expect(rod).toContain('data-testid="detail-part-qty">3<');
    expect(rod).not.toContain('detail-part-qty-input');
  });
});
