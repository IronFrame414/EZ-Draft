// EZD-814 (S04b Support notice "Open detail"; S04b Validation "Seating overhang past company limit: brackets added to
// a detail and notice shown"; board S04bCountertops notice; vault/build/assumptions/EZD-814.md Settled "Which detail
// the support brackets go to"). Hand counts (as EZD-415, test-fixture.ts islandModel): the island back is 76 1/2"
// long; at 24" o.c. ceil(76.5 / 24) = 4 brackets, at 16" o.c. ceil(76.5 / 16) = 5. The limit is 10", so 12" needs
// support and 10" does not.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { createModelStore, type ModelStore } from '../model/model-store';
import { modelObjects } from '../cabinets/cabinet-view';
import { CT_FLOOR, CT_ISLAND, islandModel } from '../countertops/test-fixture';
import { countertopPieces } from '../countertops/trace-tool';
import { createCountertopSelectionStore } from '../countertops/selection-store';
import { countertopSupportSettings, countertopTypedChanges } from '../countertops/overhang-tool';
import { CountertopPieceInspector } from '../../lazy/countertops/CountertopPieceInspector';
import { bracketSize, supportDetailOf, withSupportDetails } from './support-detail';

const BRACKET_PART = '55555555-5555-4555-8555-555555555555';
const defaults = (spacing: number) => ({
  seating_support_limit: 10,
  countertop_bracket_spacing: spacing,
  countertop_seat_width: 24,
});

function ids() {
  let n = 0;
  return () => `c0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

function setup(serverNext = 4) {
  const store = createModelStore({ objects: islandModel() });
  const newId = ids();
  const ctx = {
    serverNext,
    bracketPartId: BRACKET_PART,
    title: 'Seating overhang support',
    layerName: 'Layer 1',
    partName: 'Steel bracket',
    newId,
  };
  const pieces = () => countertopPieces(modelObjects(store.getState().objects), CT_FLOOR);
  const island = () => pieces().find((p) => p.id === CT_ISLAND)!;
  const setBack = (overhang: number, spacing = 24) =>
    store.applyEdit(
      withSupportDetails(
        store.getState().objects,
        countertopTypedChanges(
          pieces(),
          CT_ISLAND,
          0,
          overhang,
          countertopSupportSettings(defaults(spacing)),
        ),
        ctx,
      ),
    );
  return { store, island, setBack, pieces };
}

function detailIn(store: ModelStore, id: string): DetailData {
  const v = store.getState().objects.get(id)!;
  const parsed = parseStoredObject({
    id,
    type: v.type,
    schema_version: v.schemaVersion,
    data: v.data,
  });
  if (!parsed.ok || parsed.object.type !== 'detail') throw new Error('not a detail');
  return parsed.object.data;
}

describe('EZD-814 countertop support detail', () => {
  it('a top that first needs support makes the detail with its steel brackets and links it, in one edit', () => {
    const { store, island, setBack } = setup(4);
    setBack(12);
    const link = island().data.attributes.supportDetailId!;
    expect(link).toBeTruthy();
    const d = detailIn(store, link);
    expect(d.number).toBe(4);
    expect(d.title).toBe('Seating overhang support');
    expect(d.start).toBe('parts');
    expect(d.parts.map((p) => [p.name, p.qty, p.size, p.existing, p.libraryPartId])).toEqual([
      ['Steel bracket', 4, '24" o.c.', false, BRACKET_PART],
    ]);
    // One undo step takes both back.
    store.undo();
    expect(store.getState().objects.has(link)).toBe(false);
    expect(island().data.attributes.supportDetailId ?? null).toBeNull();
  });

  it('a count or spacing change updates the bracket row of the same detail', () => {
    const { store, island, setBack } = setup();
    setBack(12);
    const link = island().data.attributes.supportDetailId!;
    setBack(14, 16);
    expect(island().data.attributes.supportDetailId).toBe(link);
    expect(detailIn(store, link).parts.map((p) => [p.qty, p.size])).toEqual([[5, '16" o.c.']]);
  });

  it('no longer needing support removes the bracket row and keeps the detail; needing it again fills it again', () => {
    const { store, island, setBack } = setup();
    setBack(12);
    const link = island().data.attributes.supportDetailId!;
    setBack(10);
    expect(island().data.attributes.support ?? null).toBeNull();
    expect(detailIn(store, link).parts).toEqual([]);
    expect(island().data.attributes.supportDetailId).toBe(link);
    setBack(12);
    expect(island().data.attributes.supportDetailId).toBe(link);
    expect(detailIn(store, link).parts.map((p) => p.qty)).toEqual([4]);
  });

  it('a detail already in the model takes the number after it', () => {
    const { store, island, setBack } = setup(1);
    setBack(12);
    const first = detailIn(store, island().data.attributes.supportDetailId!);
    expect(first.number).toBe(1);
    expect(supportDetailOf(store.getState().objects, island().data)).toEqual({
      id: island().data.attributes.supportDetailId,
      number: 1,
    });
  });

  it('a top with no seating side makes no detail', () => {
    const { store, island, setBack } = setup();
    const before = store.getState().objects.size;
    setBack(1.5);
    expect(store.getState().objects.size).toBe(before);
    expect(island().data.attributes.supportDetailId ?? null).toBeNull();
  });

  it('bracket size reads as the board ("24\\" o.c.")', () => {
    expect(bracketSize(24)).toBe('24" o.c.');
  });

  it('the notice names the detail as the board: "... 4 steel brackets added to detail D-4 at 24" o.c."', () => {
    const { store, setBack, pieces } = setup(4);
    setBack(12);
    const selection = createCountertopSelectionStore();
    selection.getState().select(CT_ISLAND, 0);
    const ui: ReactElement = (
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <CountertopPieceInspector
          store={store}
          pieces={pieces()}
          selection={selection}
          defaults={defaults(24)}
          canEdit
        />
      </MessagesProvider>
    );
    const s = renderToStaticMarkup(ui).replace(/&quot;/g, '"');
    expect(elements(s, 'countertop-support-text').map((e) => textOf(e.inner))).toEqual([
      '12" overhang needs support. 4 steel brackets added to detail D-4 at 24" o.c.',
    ]);
  });
});
