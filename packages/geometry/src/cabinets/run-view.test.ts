// EZD-3012a (AC-EZD-3012a-1 "On the sample kitchen, cabinetRunViews gives one view for the north wall face whose base
// row is B18, RNG30, B18, DW24, SB36, B18 at x 0, 18, 48, 66, 90, 126, one view for the east wall face, and one for the
// island with B24, DB24, B24 at x 0, 24, 48"). Expected places are the spec's sample model ("Acceptance tests > Sample
// model") and the prototype's offsets in the fixture (SAMPLE_KITCHEN_PROTOTYPE_OFFSETS): north uppers at 0, 48, 66 and
// 126; on the east wall, measured from its south inside end, REF36 at 169 1/2 - 24 3/4 - 36 = 108 3/4 with W3615 over
// it and T2484 at 169 1/2 - 127 3/4 - 24 = 17 3/4. The island starts at (49 3/4 - 12, 169 1/2 - 75 3/4 - 12).
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  SAMPLE_KITCHEN_INSIDE_WIDTH as W,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import type { CabinetRun } from './run';
import { cabinetRunRowPlaces, cabinetRunViews, type CabinetRunView } from './run-view';

const kitchen = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const row = (v: CabinetRunView, r: 'base' | 'upper') =>
  v[r].map((m) => [m.member.data.attributes.code, m.x]);

const levelOf = (objects: ModelObject[]) => objects.find((o) => o.type === 'floor')!.id;
const wallAt = (
  objects: ModelObject[],
  start: { x: number; y: number },
  end: { x: number; y: number },
) =>
  objects.find(
    (o) =>
      o.type === 'wall' &&
      o.data.geometry.start.x === start.x &&
      o.data.geometry.start.y === start.y &&
      o.data.geometry.end.x === end.x &&
      o.data.geometry.end.y === end.y,
  )!.id;

describe('EZD-3012a cabinetRunViews on the sample kitchen', () => {
  const objects = kitchen();
  const views = cabinetRunViews(objects, levelOf(objects));
  const north = wallAt(objects, { x: 0, y: D }, { x: W, y: D });
  const east = wallAt(objects, { x: W, y: 0 }, { x: W, y: D });

  it('AC-EZD-3012a-1: three views, the north face, the east face and the island', () => {
    expect(views.map((v) => v.host)).toEqual([
      { kind: 'wall', wallId: east, side: 'left' },
      { kind: 'wall', wallId: north, side: 'right' },
      { kind: 'run', runId: expect.any(String) },
    ]);
  });

  it('AC-EZD-3012a-1: the north face base row is B18, RNG30, B18, DW24, SB36, B18 at x 0, 18, 48, 66, 90, 126', () => {
    const v = views.find((x) => x.host.kind === 'wall' && x.host.wallId === north)!;
    expect(v.start).toEqual({ x: 0, y: D });
    expect(v.axis).toEqual({ x: 1, y: 0 });
    expect(row(v, 'base')).toEqual([
      ['B18', 0],
      ['RNG30', 18],
      ['B18', 48],
      ['DW24', 66],
      ['SB36', 90],
      ['B18', 126],
    ]);
    // The uppers keep the gaps over the range and the sink.
    expect(row(v, 'upper')).toEqual([
      ['W1830', 0],
      ['W1830', 48],
      ['W2430', 66],
      ['W1830', 126],
    ]);
  });

  it('AC-EZD-3012a-1: the east face gathers both east runs: T2484 and REF36 in the base row, W3615 above', () => {
    const v = views.find((x) => x.host.kind === 'wall' && x.host.wallId === east)!;
    expect(v.start).toEqual({ x: W, y: 0 });
    expect(v.axis).toEqual({ x: 0, y: 1 });
    // Floor-zone groups (tall, appliance) are the base row.
    expect(row(v, 'base')).toEqual([
      ['T2484', 17.75],
      ['REF36', 108.75],
    ]);
    expect(row(v, 'upper')).toEqual([['W3615', 108.75]]);
  });

  it('AC-EZD-3012a-1: the island is B24, DB24, B24 at x 0, 24, 48 from its start', () => {
    const v = views.find((x) => x.host.kind === 'run')!;
    expect(v.start).toEqual({ x: 37.75, y: 81.75 });
    expect(v.axis).toEqual({ x: 1, y: 0 });
    expect(row(v, 'base')).toEqual([
      ['B24', 0],
      ['DB24', 24],
      ['B24', 48],
    ]);
    expect(v.upper).toEqual([]);
  });

  it('another level has no views', () => {
    expect(cabinetRunViews(objects, '44234c39-7f4e-4f09-8b77-92e9c457f84b')).toEqual([]);
  });

  it("each run's rows read the views in the run's own frame: the north uppers keep their gaps, the east runs start at 0", () => {
    const runs = objects.filter((o): o is CabinetRun => o.type === 'cabinet_run');
    const places = (name: string, r: 'base' | 'upper') =>
      cabinetRunRowPlaces(
        runs.find((x) => x.data.attributes.name === name)!,
        r,
        objects,
      ).map((m) => [m.member.data.attributes.code, m.x]);
    expect(places('North wall', 'upper')).toEqual([
      ['W1830', 0],
      ['W1830', 48],
      ['W2430', 66],
      ['W1830', 126],
    ]);
    // The Refrigerator run starts at the REF36's north end and runs south: REF36 and W3615 at 0.
    expect(places('Refrigerator', 'base')).toEqual([['REF36', 0]]);
    expect(places('Refrigerator', 'upper')).toEqual([['W3615', 0]]);
    expect(places('Pantry', 'base')).toEqual([['T2484', 0]]);
    expect(places('Island', 'base')).toEqual([
      ['B24', 0],
      ['DB24', 24],
      ['B24', 48],
    ]);
  });
});
