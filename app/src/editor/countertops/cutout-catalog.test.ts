// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602" (a): "a countertop cutout over a
// fixture with a catalog item reads install_specs.cutout W × D (entered in EZD-1605) and shows as linked"; assumptions
// EZD-413 "Cutout size and place"). The EZD-413 test's top A (x 0 to 144, y 0 to 25 1/2) with a 33 × 22 sink centred at
// (90, 12) (cutout-tool.test.ts): linked to an item whose cutout is 31 × 17, its cutout takes 31 × 17 at the sink's
// centre and direction, linked to the sink; a cutout spec with only a width keeps the sink's own depth.
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { CatalogSpecs } from '../../lib/catalog/catalog-specs';
import { createModelStore } from '../model/model-store';
import { modelObjects } from '../cabinets/cabinet-view';
import { countertopCutoutChanges } from './cutout-tool';
import { countertopPieces, countertopTraceChanges, countertopTraceDefaults } from './trace-tool';
import { CT_FLOOR, ctId as id, fixtureValue, twoRunModel } from './test-fixture';

const ITEM = 'a0000000-0000-4000-8000-000000000001';

const counter = (start: number) => {
  let n = start;
  return () => id(n++);
};

function linkedSink(itemId: string | null): ObjectValue {
  const v = fixtureValue('sink', { x: 90, y: 12 }, 33, 22);
  const data = v.data as { attributes: Record<string, unknown> };
  return { ...v, data: { ...v.data, attributes: { ...data.attributes, catalogItemId: itemId } } };
}

function cutoutWith(itemId: string | null, specs: CatalogSpecs) {
  const model = new Map(twoRunModel());
  model.set(id(50), linkedSink(itemId));
  const store = createModelStore({ objects: model });
  store.applyEdit(
    countertopTraceChanges(
      modelObjects(store.getState().objects),
      CT_FLOOR,
      countertopTraceDefaults(null),
      counter(100),
    ).changes,
  );
  const r = countertopCutoutChanges(
    modelObjects(store.getState().objects),
    CT_FLOOR,
    { x: 95, y: 15 },
    { kind: 'cooktop', width: 30, depth: 21 },
    counter(200),
    null,
    specs,
  );
  store.applyEdit(r.changes);
  return countertopPieces(modelObjects(store.getState().objects), CT_FLOOR).find((p) => p.id === id(100))!
    .data.attributes.cutouts;
}

describe('EZD-1602 cutout size from the catalog', () => {
  it("over a sink placed from the catalog the cutout is the item's cutout size, linked to the sink", () => {
    expect(cutoutWith(ITEM, { [ITEM]: { cutout: { width: 31, depth: 17 } } })).toEqual([
      {
        id: id(200),
        kind: 'sink',
        center: { x: 90, y: 12 },
        axis: { x: 1, y: 0 },
        width: 31,
        depth: 17,
        fixtureId: id(50),
      },
    ]);
  });

  it("a cutout size with one side empty keeps the sink's own for that side", () => {
    expect(cutoutWith(ITEM, { [ITEM]: { cutout: { width: 31, depth: null } } })?.[0]).toMatchObject({
      width: 31,
      depth: 22,
    });
  });

  it("an item with no cutout size, or a sink with no item, keeps the sink's W × D", () => {
    expect(cutoutWith(ITEM, { [ITEM]: { volts: 120, amps: 10 } })?.[0]).toMatchObject({ width: 33, depth: 22 });
    expect(cutoutWith(null, { [ITEM]: { cutout: { width: 31, depth: 17 } } })?.[0]).toMatchObject({
      width: 33,
      depth: 22,
    });
  });
});
