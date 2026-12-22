// EZD-3031 (AC-EZD-3031-2, -3). Expected values: the ticket's standard configurations (base 24" deep, 34 1/2" high,
// counter; wall W<width><height>, 12" deep, no counter; tall T<width><height>, 24" deep; appliance spaces with counter
// only for DW24) and the sample kitchen's appliance sizes (fixtures/sample-kitchen.ts: RNG30 30 x 26 x 34 1/2,
// DW24 24 x 24 x 34 1/2, REF36 36 x 30 x 70).
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type StoredObject } from '../schema';
import v6 from '../schema/samples/v6.json';
import { cabinetFromCatalog, type CabinetCatalogItem } from './catalog';

const item = (
  model: string,
  subcategory: string,
  width: number,
  depth: number,
  height: number,
  group: string,
  counter: boolean,
): CabinetCatalogItem => ({
  id: '0b9f5c7e-1d2a-4c3b-8e4f-5a6b7c8d9e0f',
  model,
  subcategory,
  width,
  depth,
  height,
  installSpecs: { group, counter },
});

const B24 = item('B24', 'base', 24, 24, 34.5, 'base', true);
const W1830 = item('W1830', 'wall', 18, 12, 30, 'wall', false);
const T2484 = item('T2484', 'tall', 24, 24, 84, 'tall', false);
const DW24 = item('DW24', 'appliance', 24, 24, 34.5, 'appliance', true);
const RNG30 = item('RNG30', 'appliance', 30, 26, 34.5, 'appliance', false);
const REF36 = item('REF36', 'appliance', 36, 30, 70, 'appliance', false);

const pick = (i: CabinetCatalogItem) => {
  const a = cabinetFromCatalog(i);
  if (a === null) throw new Error('no cabinet');
  return {
    code: a.code,
    group: a.group,
    counter: a.counter,
    width: a.width,
    depth: a.depth,
    height: a.height,
  };
};

// A stored cabinet_box from the v6 sample, its attributes replaced.
const SAMPLE = (v6 as unknown as { objects: StoredObject[] }).objects.find((o) => o.type === 'cabinet_box')!;
const stored = (attributes: unknown): StoredObject => {
  const o = structuredClone(SAMPLE);
  (o.data as { attributes: unknown }).attributes = attributes;
  return o;
};

describe('EZD-3031 cabinetFromCatalog', () => {
  it('AC-EZD-3031-2: B24 is a base box with counter, 24 wide, 24 deep, 34 1/2 high', () => {
    expect(pick(B24)).toEqual({
      code: 'B24',
      group: 'base',
      counter: true,
      width: 24,
      depth: 24,
      height: 34.5,
    });
  });

  it('AC-EZD-3031-2: W1830 is a wall box with no counter, 18 wide, 30 high, 12 deep', () => {
    expect(pick(W1830)).toEqual({
      code: 'W1830',
      group: 'wall',
      counter: false,
      width: 18,
      depth: 12,
      height: 30,
    });
  });

  it('AC-EZD-3031-2: T2484 is a tall box 24 wide and 84 high', () => {
    expect(pick(T2484)).toMatchObject({ code: 'T2484', group: 'tall', width: 24, height: 84 });
  });

  it('AC-EZD-3031-2: DW24 is an appliance with counter; RNG30 and REF36 are appliances without', () => {
    expect(pick(DW24)).toMatchObject({ code: 'DW24', group: 'appliance', counter: true });
    expect(pick(RNG30)).toMatchObject({ code: 'RNG30', group: 'appliance', counter: false });
    expect(pick(REF36)).toMatchObject({ code: 'REF36', group: 'appliance', counter: false });
  });

  it('every built box parses as a cabinet_box and keeps the catalog item id', () => {
    for (const i of [B24, W1830, T2484, DW24, RNG30, REF36]) {
      const a = cabinetFromCatalog(i);
      expect(a?.catalogItemId).toBe(i.id);
      expect(parseStoredObject(stored(a)).ok, i.model ?? '').toBe(true);
    }
  });

  it('AC-EZD-3031-3: B24 edited to 27" wide parses and keeps its catalog code and group', () => {
    const a = cabinetFromCatalog(B24)!;
    const r = parseStoredObject(stored({ ...a, width: 27 }));
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'cabinet_box') throw new Error('refused');
    expect(r.object.data.attributes).toMatchObject({
      code: 'B24',
      group: 'base',
      counter: true,
      width: 27,
      depth: 24,
      height: 34.5,
    });
  });

  it('an item with no group or counter, no code or no size is not a cabinet configuration', () => {
    expect(cabinetFromCatalog({ ...B24, installSpecs: {} })).toBeNull();
    expect(cabinetFromCatalog({ ...B24, installSpecs: { group: 'island', counter: true } })).toBeNull();
    expect(cabinetFromCatalog({ ...B24, installSpecs: { group: 'base' } })).toBeNull();
    expect(cabinetFromCatalog({ ...B24, model: '  ' })).toBeNull();
    expect(cabinetFromCatalog({ ...B24, width: null })).toBeNull();
    expect(cabinetFromCatalog({ ...B24, id: 'not-a-uuid' })?.catalogItemId).toBeNull();
  });
});
