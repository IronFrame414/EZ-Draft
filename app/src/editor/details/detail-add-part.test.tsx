// EZD-817 (AC-EZD-817-1 "A part added in S15h appears in the detail editor's Add part list."; S10 Add part "Inserts a
// reusable part"; EZD-806 Settled "Part fields": parts are copies of the library): the Parts tab's Add part button and
// the row a picked library part makes. The list opening and a pick are covered in app/e2e/libraries.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { detailDataSchema, newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailLeftPanel } from './DetailLeftPanel';
import { withLibraryPart } from './detail-model';

const L1 = '22222222-2222-4222-8222-222222222222';
const ROW = '44444444-4444-4444-8444-444444444444';
const LIB = '55555555-5555-4555-8555-555555555555';

const start = (): DetailData =>
  newDetailData({
    number: 1,
    title: 'Grab bar blocking',
    scale: '1-1/2',
    start: 'parts',
    layerId: L1,
    layerName: 'Layer 1',
  });

const parts = (edit: boolean) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <DetailLeftPanel
        tab="parts"
        onTab={() => {}}
        detail={start()}
        details={[]}
        library={[]}
        currentId={null}
        onOpen={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'wood', libraryHatchId: null }}
        onHatch={() => {}}
        libraryParts={[{ id: LIB, name: '2x8 blocking', size: '1 1/2 × 7 1/4' }]}
        edit={edit ? () => {} : undefined}
      />
    </MessagesProvider>,
  );

describe('EZD-817 Add part', () => {
  it('a picked library part becomes a parts-list row: name and size copied, qty 1, new, linked to the library', () => {
    const next = withLibraryPart(start(), ROW, {
      id: LIB,
      name: '2x8 blocking',
      size: '1 1/2 × 7 1/4',
    });
    expect(next.parts).toEqual([
      {
        id: ROW,
        name: '2x8 blocking',
        size: '1 1/2 × 7 1/4',
        qty: 1,
        existing: false,
        libraryPartId: LIB,
        shapeIds: [],
      },
    ]);
    expect(detailDataSchema.safeParse(next).success).toBe(true);
  });

  it('a part with no size ("Steel bracket") is a valid row', () => {
    const next = withLibraryPart(start(), ROW, { id: LIB, name: 'Steel bracket', size: '' });
    expect(next.parts[0].size).toBe('');
    expect(detailDataSchema.safeParse(next).success).toBe(true);
  });

  it('shows Add part (list closed) when the detail can be edited, and none in view only', () => {
    const editable = parts(true);
    expect(editable).toContain('data-testid="detail-add-part"');
    expect(editable).toContain('>Add part<');
    expect(editable).toContain('aria-expanded="false"');
    expect(editable).not.toContain('data-testid="detail-add-part-list"');
    expect(parts(false)).not.toContain('data-testid="detail-add-part"');
  });
});
