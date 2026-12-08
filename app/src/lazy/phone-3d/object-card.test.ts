// EZD-1405 (board S17c3DPhone object card: "SB36", Width 36", Depth 24", Height 34 1/2", Finish "Shaker, Midnight";
// S17 "Company costs never shown"; vault/build/assumptions/EZD-1405.md Settled "3D tab contents"). The card of a tapped
// object: the cabinet code as its tag, sizes in the 03g display, the typed finish or the catalog item's name, the room
// it stands in, and nothing about money.
import { describe, expect, it } from 'vitest';
import { objectCard, type CardObject, type CardRoom } from './object-card';

const F1 = '11111111-1111-4111-8111-111111111111';
const ROOM: CardRoom = { id: 'r1', name: 'Kitchen', box: { minX: 0, minY: 0, maxX: 156, maxY: 156 }, level: F1 };
const typeName = (t: string) => `type:${t}`;

const objects = new Map<string, CardObject>([
  [
    'run1',
    {
      type: 'cabinet_run',
      data: { geometry: { hostWallId: null, start: { x: 10, y: 140 }, axis: { x: 1, y: 0 } }, level: F1, attributes: { name: 'Back run', base: ['sb36'], upper: [] } },
    },
  ],
  [
    'sb36',
    {
      type: 'cabinet_box',
      data: {
        status: 'new',
        level: F1,
        attributes: { code: 'SB36', width: 36, depth: 24, height: 34.5, finish: 'Shaker, Midnight', catalogItemId: null },
      },
    },
  ],
  [
    'ref',
    {
      type: 'fixture',
      data: { geometry: { position: { x: 120, y: 20 } }, level: F1, attributes: { width: 36, depth: 30, height: 70, catalogItemId: 'C0FFEE00-0000-4000-8000-000000000000' } },
    },
  ],
]);

describe('EZD-1405 3D object card', () => {
  it('a cabinet: code, sizes, finish, room', () => {
    expect(objectCard('sb36', objects, [ROOM], {}, typeName)).toEqual({
      id: 'sb36',
      tag: 'SB36',
      name: 'SB36',
      where: 'Kitchen',
      width: '36"',
      depth: '24"',
      height: '34 1/2"',
      finish: 'Shaker, Midnight',
    });
  });

  it('a fixture: its kind, sizes, catalog item name as finish', () => {
    const card = objectCard('ref', objects, [ROOM], { 'c0ffee00-0000-4000-8000-000000000000': 'Fridge, stainless' }, typeName);
    expect(card).toMatchObject({ tag: null, name: 'type:fixture', where: 'Kitchen', height: '70"', finish: 'Fridge, stainless' });
  });

  it('nothing for an unknown id; no money field on the card', () => {
    expect(objectCard('nope', objects, [ROOM], {}, typeName)).toBeNull();
    const card = objectCard('sb36', objects, [ROOM], {}, typeName)!;
    expect(Object.keys(card).filter((k) => /cost|price|sell|markup|amount/i.test(k))).toEqual([]);
  });
});
