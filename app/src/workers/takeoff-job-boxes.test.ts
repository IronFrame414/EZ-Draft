// EZD-3111 (the ticket: "A catalog item that names its own box type in its takeoff items (EZD-3029) uses that
// instead"; vault/build/assumptions/EZD-3111.md): the box type by catalog item sent with the job reaches the takeoff.
// Model: the counts fixture (fixtures/counts.md), whose two New recessed lights (0x86, 0x87) give 2 ceiling boxes in
// the New scope; the first is given a catalog item that names a fan-rated box.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boxTypeByItemOf, readSettings, runTakeoff } from './takeoff-job';

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/geometry/src/takeoff/fixtures',
);
const read = (f: string) => JSON.parse(readFileSync(path.join(fixtures, f), 'utf8'));
const model = read('counts.model.json') as { objects: unknown[] };
const kb = read('kitchen-bath.expected.json') as { settings: Record<string, unknown> };
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ITEM = 'c0ffee00-0000-4000-8000-000000003111';

const objects = model.objects.map((o) => {
  const s = o as { id: string; data: { attributes: Record<string, unknown> } };
  return s.id === uid(0x86)
    ? { ...s, data: { ...s.data, attributes: { ...s.data.attributes, catalogItemId: ITEM } } }
    : o;
});
type Line = { item: string; key: string; qty: number };
const boxQty = (lines: unknown[], key: string) =>
  (lines as Line[]).filter((l) => l.item === 'box' && l.key === key).reduce((s, l) => s + l.qty, 0);

describe('EZD-3111 boxTypeByItem on the takeoff job', () => {
  it('a catalog item’s own box type replaces the one its host gives, keyed without regard to case', () => {
    const settings = { ...kb.settings, boxTypeByItem: { [ITEM.toUpperCase()]: 'fan_rated' } };
    const lines = runTakeoff({ objects, settings, scope: 'new' });
    expect(boxQty(lines, 'fan_rated')).toBe(1);
    expect(boxQty(lines, 'ceiling')).toBe(1);
  });

  it('without the map, or with a value that is not a box type, the host decides', () => {
    for (const settings of [
      kb.settings,
      { ...kb.settings, boxTypeByItem: { [ITEM]: 'junction' } },
    ]) {
      const lines = runTakeoff({ objects, settings, scope: 'new' });
      expect(boxQty(lines, 'fan_rated')).toBe(0);
      expect(boxQty(lines, 'ceiling')).toBe(2);
    }
  });

  it('reads only box types, and leaves the setting out when none is sent', () => {
    expect(boxTypeByItemOf({ A: 'wall', b: 'floor', c: 'junction', d: 3 })).toEqual({
      a: 'wall',
      b: 'floor',
    });
    expect(boxTypeByItemOf(null)).toEqual({});
    expect('boxTypeByItem' in readSettings(kb.settings)).toBe(false);
  });
});
