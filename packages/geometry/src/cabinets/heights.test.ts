// EZD-3017 (2.5D build spec "Geometry and height rules > Cabinet heights", rules 1 to 4, 6 and 7; AC-EZD-3017-1 to -4).
// Expected numbers are the spec's: wall base height 34 1/2 and wall-cabinet top 84 by default (spec "Model data >
// Wall"), counter 1 1/2" thick, toe kick 4" high and 3" deep, so a base box tops at 36" with its counter; a W1830 (30"
// high) hangs 84 - 30 = 54 to 84, a W3615 (15" high) 84 - 15 = 69 to 84, a T2484 stands 0 to 84. The sample kitchen's
// north base row (spec "Acceptance tests > Sample model", fixture offsets) is B18 0-18, RNG30 18-48, B18 48-66, DW24
// 66-90, SB36 90-126, B18 126-144; RNG30 carries no counter, so the counter runs 0-18 and 48-144.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject } from '../schema';
import { createWallData, type WallObject } from '../walls/wall';
import { cabinetRunLayout } from './elevation';
import {
  baseCabinetOnWallHeights,
  cabinetHasCounter,
  counterTopHeight,
  hostedCabinetHeights,
  islandBaseCabinetHeights,
  tallCabinetHeights,
  toeKickSize,
  wallCabinetSpan,
} from './heights';
import type { CabinetRun, CabinetRunMember } from './run';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
const ISLAND = 'bbf876ba-3f51-4bdc-a79b-74af4fe95f46';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (cabinetHeights?: { base: number; wallTop: number }): WallObject => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 240, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  const data =
    cabinetHeights === undefined
      ? made.data
      : { ...made.data, attributes: { ...made.data.attributes, cabinetHeights } };
  return { id: WALL, type: 'wall', data };
};

type BoxSpec = {
  code: string;
  width: number;
  height: number;
  group: 'base' | 'wall' | 'tall' | 'appliance';
  counter: boolean;
  boxType?: 'base' | 'wall' | 'tall' | 'appliance_panel';
  heightOverride?: number;
};

const box = (
  b: BoxSpec,
  host: { kind: 'wall'; offset: number } | { kind: 'run'; offset: number } | null,
): CabinetRunMember => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    ...(host === null
      ? {}
      : {
          geometry: {
            host:
              host.kind === 'wall'
                ? { kind: 'wall' as const, wallId: WALL, side: 'left' as const }
                : { kind: 'run' as const, runId: ISLAND },
            offset: host.offset,
          },
        }),
    status: 'new',
    level: LEVEL,
    attributes: {
      code: b.code,
      boxType: b.boxType ?? (b.group === 'wall' ? 'wall' : b.group === 'tall' ? 'tall' : 'base'),
      width: b.width,
      depth: b.group === 'wall' ? 12 : 24,
      height: b.height,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group: b.group,
      counter: b.counter,
      ...(b.heightOverride === undefined ? {} : { heightOverride: b.heightOverride }),
    },
  },
});

const B18: BoxSpec = { code: 'B18', width: 18, height: 34.5, group: 'base', counter: true };
const B24: BoxSpec = { code: 'B24', width: 24, height: 34.5, group: 'base', counter: true };
const W1830: BoxSpec = { code: 'W1830', width: 18, height: 30, group: 'wall', counter: false };
const W3615: BoxSpec = { code: 'W3615', width: 36, height: 15, group: 'wall', counter: false };
const T2484: BoxSpec = { code: 'T2484', width: 24, height: 84, group: 'tall', counter: false };

const wallRun = (base: CabinetRunMember[], upper: CabinetRunMember[] = []): CabinetRun => ({
  id: nextId(),
  type: 'cabinet_run',
  data: {
    geometry: { hostWallId: WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
    level: LEVEL,
    attributes: { name: 'Back wall', base: base.map((m) => m.id), upper: upper.map((m) => m.id) },
  },
});

const islandRun = (members: CabinetRunMember[], baseHeight?: number): CabinetRun => ({
  id: ISLAND,
  type: 'cabinet_run',
  data: {
    geometry: { hostWallId: null, start: { x: 40, y: 60 }, axis: { x: 1, y: 0 } },
    level: LEVEL,
    attributes: {
      name: 'Island',
      base: members.map((m) => m.id),
      upper: [],
      kind: 'island',
      ...(baseHeight === undefined ? {} : { baseHeight }),
    },
  },
});

describe('EZD-3017 cabinet height rules', () => {
  it('AC-EZD-3017-1: with defaults a base box is 34 1/2 from 0 with a 36" counter top; W1830 54-84, W3615 69-84, T2484 0-84', () => {
    const w = wall();
    const b = box(B18, { kind: 'wall', offset: 0 });
    expect(baseCabinetOnWallHeights(b, w)).toEqual({ bottom: 0, top: 34.5 });
    expect(counterTopHeight(34.5)).toBe(36);
    expect(wallCabinetSpan(box(W1830, { kind: 'wall', offset: 0 }), w)).toEqual({
      bottom: 54,
      top: 84,
    });
    expect(wallCabinetSpan(box(W3615, { kind: 'wall', offset: 0 }), w)).toEqual({
      bottom: 69,
      top: 84,
    });
    expect(tallCabinetHeights(box(T2484, { kind: 'wall', offset: 0 }))).toEqual({
      bottom: 0,
      top: 84,
    });
  });

  it('AC-EZD-3017-1: cabinetRunLayout stands hosted boxes by the rules', () => {
    const b = box(B18, { kind: 'wall', offset: 0 });
    const t = box(T2484, { kind: 'wall', offset: 18 });
    const w18 = box(W1830, { kind: 'wall', offset: 0 });
    const w36 = box(W3615, { kind: 'wall', offset: 60 });
    const r = wallRun([b, t], [w18, w36]);
    const layout = cabinetRunLayout(r, [wall(), b, t, w18, w36, r]);
    const byId = (id: string) => [...layout.base, ...layout.upper].find((s) => s.id === id)!;
    expect(byId(b.id).top).toBe(34.5);
    expect(byId(t.id).top).toBe(84);
    expect([byId(w18.id).bottom, byId(w18.id).top]).toEqual([54, 84]);
    expect([byId(w36.id).bottom, byId(w36.id).top]).toEqual([69, 84]);
    expect(layout.countertops).toEqual([{ x: 0, width: 18, bottom: 34.5, top: 36 }]);
  });

  it("AC-EZD-3017-1: a wall cabinet hangs from its own wall's wall-cabinet top of 90", () => {
    const w18 = box(W1830, { kind: 'wall', offset: 0 });
    const r = wallRun([], [w18]);
    const layout = cabinetRunLayout(r, [wall({ base: 34.5, wallTop: 90 }), w18, r]);
    expect([layout.upper[0]!.bottom, layout.upper[0]!.top]).toEqual([60, 90]);
  });

  it('AC-EZD-3017-2: a base box with heightOverride 30 is 30" while its neighbours stay 34 1/2; a wall box with override 90 tops at 90', () => {
    const a = box(B18, { kind: 'wall', offset: 0 });
    const low = box({ ...B18, heightOverride: 30 }, { kind: 'wall', offset: 18 });
    const c = box(B18, { kind: 'wall', offset: 36 });
    const up = box({ ...W1830, heightOverride: 90 }, { kind: 'wall', offset: 0 });
    const w = wall();
    expect(baseCabinetOnWallHeights(low, w)).toEqual({ bottom: 0, top: 30 });
    expect(wallCabinetSpan(up, w)).toEqual({ bottom: 60, top: 90 });
    const r = wallRun([a, low, c], [up]);
    const layout = cabinetRunLayout(r, [w, a, low, c, up, r]);
    expect(layout.base.map((s) => s.top)).toEqual([34.5, 30, 34.5]);
    expect(layout.upper[0]!.top).toBe(90);
  });

  it('AC-EZD-3017-3: an island base box takes the run base height (34 1/2 by default, 36 when set), whatever the wall says', () => {
    const w = wall({ base: 30, wallTop: 84 });
    const i1 = box(B24, { kind: 'run', offset: 0 });
    const plain = islandRun([i1]);
    expect(islandBaseCabinetHeights(i1, plain)).toEqual({ bottom: 0, top: 34.5 });
    expect(hostedCabinetHeights(i1, 'base', [w, i1, plain])).toEqual({ bottom: 0, top: 34.5 });
    expect(cabinetRunLayout(plain, [w, i1, plain]).base[0]!.top).toBe(34.5);

    const i2 = box(B24, { kind: 'run', offset: 0 });
    const tall = islandRun([i2], 36);
    expect(islandBaseCabinetHeights(i2, tall)).toEqual({ bottom: 0, top: 36 });
    expect(cabinetRunLayout(tall, [w, i2, tall]).base[0]!.top).toBe(36);
    expect(cabinetRunLayout(tall, [w, i2, tall]).countertops[0]).toMatchObject({
      bottom: 36,
      top: 37.5,
    });
  });

  it('AC-EZD-3017-4: the counter covers only flagged cabinets; on the sample kitchen north wall it runs 0-18 and 48-144', () => {
    const objects = sampleKitchenModel().map((o) => {
      const r = parseStoredObject(o);
      if (!r.ok) throw new Error(`${o.id} ${o.type}`);
      return r.object;
    });
    const north = objects.find(
      (o): o is CabinetRun => o.type === 'cabinet_run' && o.data.attributes.name === 'North wall',
    )!;
    const layout = cabinetRunLayout(north, objects);
    expect(layout.countertops.map((c) => [c.x, c.x + c.width])).toEqual([
      [0, 18],
      [48, 144],
    ]);
    expect(layout.countertops.every((c) => c.bottom === 34.5 && c.top === 36)).toBe(true);
    const rng = layout.base.find((s) => s.code === 'RNG30')!;
    expect(rng.counter).toBe(false);
    expect(layout.toeKick?.height).toBe(4);
    expect(layout.toeKickDepth).toBe(3);
  });

  it('AC-EZD-3017-4: the toe kick is 4" high and 3" deep with no toe kick trim', () => {
    expect(toeKickSize()).toEqual({ height: 4, depth: 3 });
    expect(toeKickSize(5)).toEqual({ height: 5, depth: 3 });
  });

  it('AC-EZD-3017-4: a box without the counter flag breaks the counter', () => {
    const range = box(
      {
        code: 'RNG30',
        width: 30,
        height: 34.5,
        group: 'appliance',
        counter: false,
        boxType: 'appliance_panel',
      },
      { kind: 'wall', offset: 18 },
    );
    expect(cabinetHasCounter(range, 'base')).toBe(false);
    const a = box(B18, { kind: 'wall', offset: 0 });
    const c = box(B18, { kind: 'wall', offset: 48 });
    const r = wallRun([a, range, c]);
    const layout = cabinetRunLayout(r, [wall(), a, range, c, r]);
    expect(layout.countertops.map((p) => [p.x, p.width])).toEqual([
      [0, 18],
      [48, 18],
    ]);
  });
});
