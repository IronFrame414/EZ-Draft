// EZD-1607 (vault/build/assumptions/EZD-1607.md Settled "Deleting an item that is placed or snapshotted": "Deleted
// items are not listed, searched or placed; their placed objects and price snapshots keep working"): the plain catalog
// list keeps a deleted item, marked `deleted: true`. A top that already uses it still shows its name in the Top
// schedule and on the on-screen sheet (the same name the PDF prints), and no picker, library line or swap list offers
// it. Names are the fixtures' own; the board's three tops are A, B, C (test-fixture.ts boardPiecesModel).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { compatibleBoxes } from '../../editor/cabinets/box-inspector';
import { libraryCatalogItem, libraryLineItems, libraryLines, libraryRow } from '../../editor/cabinets/cabinet-library';
import { cabinetView, modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, cabId } from '../../editor/cabinets/test-utils/board-run';
import { countertopMaterialChanges, countertopMaterialName } from '../../editor/countertops/material';
import { boardPiecesModel, CT_FLOOR } from '../../editor/countertops/test-fixture';
import { countertopPieces } from '../../editor/countertops/trace-tool';
import { createModelStore } from '../../editor/model/model-store';
import { groupCatalog, liveItems, type CatalogItem } from '../../lib/catalog/catalog';
import { MessagesProvider } from '../../lib/messages';
import { topScheduleCells } from '../../lib/sheets/countertop-sheet';
import { catalogFor } from '../../server/messages/catalog';
import { TopScheduleView } from '../countertops/TopSchedule';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const item = (over: Partial<CatalogItem>): CatalogItem => ({
  id: 'c0000000-0000-4000-8000-000000000001',
  category: 'countertops',
  subcategory: null,
  line: null,
  name: 'Quartz',
  brand: null,
  model: null,
  width: null,
  depth: null,
  height: null,
  finish: null,
  ...over,
});
const QUARTZ_DELETED = item({ deleted: true });
const GRANITE = item({ id: 'c0000000-0000-4000-8000-000000000002', name: 'Granite' });

// The board's three tops, all set to the (later deleted) Quartz item.
function topsOnQuartz() {
  const store = createModelStore({ objects: boardPiecesModel() });
  store.applyEdit(
    countertopMaterialChanges(countertopPieces(modelObjects(store.getState().objects), CT_FLOOR), QUARTZ_DELETED.id),
  );
  return countertopPieces(modelObjects(store.getState().objects), CT_FLOOR);
}

describe('EZD-1607 a deleted catalog item that is in use', () => {
  it('the Top schedule still shows the material name of a placed top', () => {
    const pieces = topsOnQuartz().map((p) => p.data);
    const s = html(
      <TopScheduleView pieces={pieces} catalog={[QUARTZ_DELETED, GRANITE]} canExport={false} onClose={() => {}} />,
    );
    const material = elements(s, 'top-schedule-row').map(
      (r) => [...r.inner.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => textOf(m[1]!))[1],
    );
    expect(material).toEqual(['Quartz', 'Quartz', 'Quartz']);
    expect(countertopMaterialName([QUARTZ_DELETED], QUARTZ_DELETED.id)).toBe('Quartz');
  });

  it('the on-screen sheet schedule prints the name from the list rows, not the unknown-material text', () => {
    // sheets-screen-store reads GET /api/catalog?project= and passes its { id, name } rows as `materials`.
    const materials = [QUARTZ_DELETED, GRANITE].map(({ id, name }) => ({ id, name }));
    const cells = topScheduleCells(topsOnQuartz(), { materials, profiles: [], open: [] });
    expect(cells.map((r) => r[1])).toEqual(['Quartz', 'Quartz', 'Quartz']);
  });

  it('no catalog picker lists it', () => {
    expect(liveItems([QUARTZ_DELETED, GRANITE]).map((i) => i.name)).toEqual(['Granite']);
    const tops = groupCatalog([QUARTZ_DELETED, GRANITE]).find((g) => g.category === 'countertops')!;
    expect(tops.count).toBe(1);
    expect(tops.lines.flatMap((l) => l.items.map((i) => i.name))).toEqual(['Granite']);
  });

  it('the cabinet library does not place it, and a line with only deleted items is not offered', () => {
    const cab = (over: Partial<CatalogItem>): CatalogItem =>
      item({ category: 'cabinets', subcategory: 'base', line: 'Generic', name: 'Base', width: 24, depth: 24, height: 34.5, ...over });
    const items = [
      cab({ id: 'g24', deleted: true }),
      cab({ id: 'g21', width: 21 }),
      cab({ id: 's24', line: 'Shaker', deleted: true }),
    ];
    // Row b1 is the base row, B9 to B24 in 3" steps (S04 library).
    const row = libraryRow('b1')!;
    expect(libraryLines(items)).toEqual(['Generic']);
    expect(libraryCatalogItem(items, 'Generic', row, 24)).toBeNull();
    expect(libraryCatalogItem(items, 'Generic', row, 21)?.id).toBe('g21');
    expect(libraryLineItems(items, 'Generic', row)).toEqual({ '21': 'g21' });
  });

  it('Swap box does not offer it', () => {
    const cab = (id: string, model: string, over: Partial<CatalogItem> = {}): CatalogItem =>
      item({ id, category: 'cabinets', subcategory: 'sink_base', line: 'Generic', name: 'Sink base', model, width: 36, depth: 24, height: 34.5, ...over });
    const parsed = modelObjects(boardModel());
    const view = cabinetView(parsed, CAB_FLOOR)!;
    const catalog = [
      cab('d0000000-0000-4000-8000-000000000001', 'SB36'),
      cab('d0000000-0000-4000-8000-000000000002', 'SB36-OLD', { deleted: true }),
    ];
    // cabId(4) is the board's SB36 sink base (box-inspector.test.ts).
    expect(compatibleBoxes(view, parsed, cabId(4), catalog).map((i) => i.model)).toEqual(['SB36']);
  });
});
