// EZD-3085 (2.5D build spec "Stacked symbols on flattened sheets" rules 1 to 4, "Working plan", behavior test 6;
// AC-EZD-3085-1, -4). Expected values: the sample kitchen (fixtures/sample-kitchen.ts) puts a switch (48") and a
// receptacle (16") on the west wall at offset 79 3/4", that wall running south to north along x 0 with the room on
// its right face, which is the wall's line; so offset s is the plan point (0, s). The spec's 10" rule moves the later
// of the two (ties by id, EZD-3084) to 89 3/4", with a leader from (0, 79 3/4") to (0, 89 3/4").
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject } from '../schema';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { buildDrawingList } from './build';
import { STACKED_SYMBOLS_NOTE, sheetShowsObject, stackWallSymbols } from './stacked-drawing';

type Device = Extract<ModelObject, { type: 'device' }>;

function kitchen() {
  const objects = sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error('parse');
    return r.object;
  });
  const level = objects.find((o) => o.type === 'floor')!.id;
  const west = objects.find(
    (o) => o.type === 'wall' && o.data.geometry.start.x === 0 && o.data.geometry.end.x === 0,
  )!;
  const onWest = objects.filter(
    (o): o is Device =>
      o.type === 'device' && o.data.geometry.host?.kind === 'wall' && o.data.geometry.host.wallId === west.id,
  );
  const at = (kind: string) =>
    onWest.filter((d) => d.data.attributes.kind === kind && d.data.geometry.host?.kind === 'wall' && d.data.geometry.host.offset === 79.75);
  const sw = at('switch_single')[0]!;
  const rec = at('receptacle_duplex')[0]!;
  // EZD-3084: ties sort by id, so the one with the larger id is the one that moves.
  const [stays, moves] = sw.id < rec.id ? [sw, rec] : [rec, sw];
  return { objects, level, west, sw, rec, stays, moves };
}

describe('EZD-3085 stackWallSymbols', () => {
  it('the spec note', () => {
    expect(STACKED_SYMBOLS_NOTE).toBe('Symbols at the same spot are offset, with a leader to the true location.');
  });

  it('AC-EZD-3085-1: the west wall switch and receptacle at 79 3/4" draw 10" apart with one leader', () => {
    const { objects, stays, moves } = kitchen();
    const out = stackWallSymbols(objects, () => true);
    expect(out.moved).toEqual([{ id: moves.id, at: { x: 0, y: 89.75 }, trueAt: { x: 0, y: 79.75 } }]);
    const drawn = (id: string) => {
      const d = out.objects.find((o) => o.id === id) as Device;
      return d.data.geometry.host?.kind === 'wall' ? d.data.geometry.host.offset : null;
    };
    expect(drawn(stays.id)).toBe(79.75);
    expect(drawn(moves.id)).toBe(89.75);
    expect(out.leaders).toEqual([
      { kind: 'line', role: 'beyond', layer: 'new', objectId: moves.id, from: { x: 0, y: 79.75 }, to: { x: 0, y: 89.75 } },
    ]);
  });

  it('AC-EZD-3085-4: the input objects keep their stored offsets', () => {
    const { objects } = kitchen();
    const before = structuredClone(objects);
    stackWallSymbols(objects, () => true);
    expect(objects).toEqual(before);
  });

  it('only the shown devices are stacked: with the switch left out the receptacle stays at 79 3/4"', () => {
    const { objects, sw } = kitchen();
    const out = stackWallSymbols(objects, (o) => o.id !== sw.id);
    expect(out.moved).toEqual([]);
    expect(out.leaders).toEqual([]);
  });

  it('E-1 shows both devices; A-1 shows neither, so nothing is stacked on A-1', () => {
    const { objects, sw, rec } = kitchen();
    const e1 = sheetShowsObject('electrical');
    const a1 = sheetShowsObject('existing_layout');
    expect([e1(sw), e1(rec)]).toEqual([true, true]);
    expect([a1(sw), a1(rec)]).toEqual([false, false]);
    expect(stackWallSymbols(objects, a1).moved).toEqual([]);
  });
});

describe('EZD-3085 buildDrawingList stackSymbols', () => {
  const view = (level: string) => ({ level, dimensionTextPt: 9, roomHatch: null, roomLabelPt: 9 });

  it('hands the moved device to extraItems at its drawn offset, adds its leader and names it', () => {
    const { objects, level, moves } = kitchen();
    let seen: number | null = null;
    const list = buildDrawingList({ objects }, view(level), [], {
      stackSymbols: () => true,
      extraItems: (onFloor) => {
        const d = onFloor.find((o) => o.id === moves.id) as Device;
        seen = d.data.geometry.host?.kind === 'wall' ? d.data.geometry.host.offset : null;
        return [];
      },
    });
    expect(seen).toBe(89.75);
    expect(list.stackedSymbols).toEqual([{ id: moves.id, at: { x: 0, y: 89.75 }, trueAt: { x: 0, y: 79.75 } }]);
    expect(
      list.items.filter((i) => i.objectId === moves.id && i.kind === 'line'),
    ).toEqual([
      { kind: 'line', role: 'beyond', layer: 'new', objectId: moves.id, from: { x: 0, y: 79.75 }, to: { x: 0, y: 89.75 } },
    ]);
  });

  it('without the option nothing is stacked and the list has no stackedSymbols', () => {
    const { objects, level } = kitchen();
    const list = buildDrawingList({ objects }, view(level));
    expect(list.stackedSymbols).toBeUndefined();
  });
});
