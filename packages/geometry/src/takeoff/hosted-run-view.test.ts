// EZD-3012b (AC-EZD-3012b-2 "Countertop pieces, cabinet takeoff counts and the countertop receptacle code check
// inputs for a wall of hosted cabinets equal what the same cabinets gave as an ordered run with no gaps"; ticket
// spec_ref "a hosted cabinet with a gap beside it draws, counts and checks at its true place").
//
// Part 1, the sample kitchen: every wall cabinet is hosted at its offset. Its base rows stand end to end along their
// walls, so the same cabinets with their host taken off (an ordered run, members butted from the run start) give the
// same pieces, counts and countertop check inputs. Its north upper row is not gapless (the range hood space: uppers at
// 0, 48, 66 and 126, run-view.test.ts), so there the hosted uppers stand at their offsets, not butted.
//
// Part 2, a gap, hand figures. A back wall on y = 0 from x 0 to 144, a left wall on x = 0 and a right wall on x = 144,
// 4 1/2" thick with their bodies outside the room (model y up), as countertops/trace.test.ts. Two rooms split the floor
// at x = 36: "West" x 0-36 and "East" x 36-144, y 0-96. Two B18 base boxes, 24" deep, hosted on the back wall's room
// face at offsets 0 and 30: 0-18 and 30-48, a 12" gap.
//   - Trace (Standard 1 1/2", Against wall 0): piece A over 0-18, its start against the left wall (0) and its far end
//     open (1 1/2"): x 0 to 19 1/2. Piece B over 30-48, both ends open: x 28 1/2 to 49 1/2. Both 24 + 1 1/2 = 25 1/2
//     deep. With no host the boxes butt (0-36): one piece, x 0 to 37 1/2.
//   - Takeoff counts: a box is counted in the room holding its footprint's middle, 12" off the wall. Hosted, the second
//     box's middle is x 30 + 9 = 39, in East; with no host it is x 18 + 9 = 27, in West.
//   - Code check inputs (nec-100-230-3 cabinetPlans): the second box's plan outline is x 30-48, y 0-24.
import { describe, expect, it } from 'vitest';
import { cabinetMemberFootprints } from '../code-check/rules/fbc-construction-2/geometry';
import { cabinetPlans, pieceTop } from '../code-check/rules/nec-100-230-3/geometry';
import { traceCountertops } from '../countertops/trace';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { countTakeoff, takeoff } from './counts';
import type { TakeoffSettings } from './takeoff';

const DEFAULTS = { standard: 1.5, againstWall: 0 };
const SETTINGS: TakeoffSettings & { countertopWaste: number; wireSlack: number } = {
  waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: 10,
  wireSlack: 15,
};

const parsed = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

// The same model with every wall-hosted cabinet's host taken off: it stands in its run's list, butted from the start.
const unhosted = (objects: readonly ModelObject[]): ModelObject[] =>
  objects.map((o) => {
    if (!('geometry' in o.data) || o.data.geometry === undefined) return o;
    if (o.type !== 'cabinet_box' && o.type !== 'cabinet_filler' && o.type !== 'cabinet_panel')
      return o;
    const g = o.data.geometry as { host?: { kind: string } };
    if (g.host?.kind !== 'wall') return o;
    const data: Record<string, unknown> = { ...o.data };
    delete data.geometry;
    return { ...o, data } as unknown as ModelObject;
  });

// The countertop pieces as code checks read them (model objects), with each piece's top.
const asPieces = (objects: readonly ModelObject[], level: string): ModelObject[] =>
  traceCountertops(objects, level, DEFAULTS).map(
    (data, i) =>
      ({
        id: `e0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        type: 'countertop_piece',
        data,
      }) as ModelObject,
  );

describe('EZD-3012b countertops, takeoff and code checks read the run view', () => {
  it('AC-EZD-3012b-2: on the sample kitchen, hosted wall cabinets give what the same ordered runs gave', () => {
    const hosted = parsed();
    const plain = unhosted(hosted);
    const level = hosted.find((o) => o.type === 'floor')!.id;
    // Some wall cabinets were hosted, so the two models differ.
    expect(plain).not.toEqual(hosted);

    const pieces = traceCountertops(hosted, level, DEFAULTS);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces).toEqual(traceCountertops(plain, level, DEFAULTS));

    const cabinets = (objects: readonly ModelObject[]) =>
      countTakeoff(objects, SETTINGS).filter((l) => l.trade === 'cabinets');
    expect(cabinets(hosted).length).toBeGreaterThan(0);
    expect(cabinets(hosted)).toEqual(cabinets(plain));
    // EZD-3100: base trim takes off only floor-zone cabinets hosted on a wall face, so with the hosts taken off the base
    // trim line differs (no cabinet comes off) and is compared apart: the hosted sample kitchen's is 25.3 LF
    // (base-trim.test.ts), the unhosted one's 304 + 144 + 60 = 508" = 42.33 -> 42.3 LF.
    // EZD-3102: the backsplash reads only counter members hosted on a wall face too, so it is compared apart: the hosted
    // north wall's is 1,692 sq in = 11.8 SF (backsplash.test.ts), and the unhosted model has none.
    const notTrim = (objects: readonly ModelObject[]) =>
      takeoff(objects, SETTINGS).filter((l) => l.item !== 'base_trim' && l.item !== 'backsplash');
    expect(notTrim(hosted)).toEqual(notTrim(plain));
    const splash = (objects: readonly ModelObject[]) =>
      takeoff(objects, SETTINGS)
        .filter((l) => l.item === 'backsplash')
        .map((l) => l.qty);
    expect(splash(hosted)).toEqual([11.8]);
    expect(splash(plain)).toEqual([]);
    const trim = (objects: readonly ModelObject[]) =>
      takeoff(objects, SETTINGS)
        .filter((l) => l.item === 'base_trim')
        .map((l) => l.qty);
    expect(trim(hosted)).toEqual([25.3]);
    expect(trim(plain)).toEqual([42.3]);

    const withTops = (objects: readonly ModelObject[]) => ({
      objects: [...objects, ...asPieces(objects, level)],
    });
    const a = withTops(hosted);
    const b = withTops(plain);
    const baseRow = (m: { objects: ModelObject[] }) =>
      cabinetPlans(m).filter((p) => p.row === 'base');
    expect(baseRow(a).length).toBeGreaterThan(0);
    expect(baseRow(a)).toEqual(baseRow(b));
    // The north uppers stand at their offsets 0, 48, 66 and 126 (none over the range at 18 to 48), not butted.
    const northUpperXs = (m: { objects: ModelObject[] }) =>
      cabinetPlans(m)
        .filter((p) => p.row === 'upper' && p.outline.every((q) => q.y > 150))
        .map((p) => Math.min(...p.outline.map((q) => q.x)));
    expect(northUpperXs(a)).toEqual([0, 48, 66, 126]);
    const tops = (m: { objects: ModelObject[] }) =>
      m.objects.flatMap((o) => (o.type === 'countertop_piece' ? [pieceTop(m, o)] : []));
    expect(tops(a)).toEqual(tops(b));
    const baseIds = new Set(baseRow(a).map((p) => p.id));
    const baseFootprints = (objects: readonly ModelObject[]) =>
      cabinetMemberFootprints(objects, level).filter((f) => baseIds.has(f.id));
    expect(baseFootprints(hosted)).toEqual(baseFootprints(plain));
  });

  describe('a 12" gap between two hosted boxes', () => {
    const sample = parsed();
    const LEVEL = sample.find((o) => o.type === 'floor')!.id;
    const roomOf = sample.find((o) => o.type === 'room')!;
    const id = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const wall = (n: number, start: Point, end: Point): ModelObject => ({
      id: id(n),
      type: 'wall',
      data: {
        geometry: { start, end },
        status: 'new',
        level: LEVEL,
        attributes: {
          thickness: 4.5,
          thicknessSide: 'right',
          height: 96,
          topCutToCeiling: false,
          bearing: false,
          layers: [
            { material: 'drywall', thickness: 0.5 },
            { material: 'stud', thickness: 3.5 },
            { material: 'drywall', thickness: 0.5 },
          ],
        },
      },
    });
    const room = (n: number, name: string, x0: number, x1: number): ModelObject =>
      ({
        ...roomOf,
        id: id(n),
        data: {
          ...roomOf.data,
          level: LEVEL,
          geometry: {
            boundary: [
              { x: x0, y: 0 },
              { x: x1, y: 0 },
              { x: x1, y: 96 },
              { x: x0, y: 96 },
            ],
          },
          attributes: { ...(roomOf.data as { attributes: object }).attributes, name },
        },
      }) as ModelObject;
    const BACK = wall(1, { x: 0, y: 0 }, { x: 144, y: 0 });
    const b18 = (n: number, offset: number | null): ModelObject =>
      ({
        id: id(n),
        type: 'cabinet_box',
        data: {
          ...(offset === null
            ? {}
            : { geometry: { host: { kind: 'wall', wallId: BACK.id, side: 'left' }, offset } }),
          status: 'new',
          level: LEVEL,
          attributes: {
            code: 'B18',
            boxType: 'base',
            width: 18,
            depth: 24,
            height: 34.5,
            faceLayout: 'drawer_door_1',
            hingeSide: 'left',
            finishedEnds: 'none',
            catalogItemId: null,
            finish: null,
            group: 'base',
            counter: true,
          },
        },
      }) as ModelObject;
    const model = (hosted: boolean): ModelObject[] => [
      { id: LEVEL, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject,
      BACK,
      wall(2, { x: 0, y: 96 }, { x: 0, y: 0 }),
      wall(3, { x: 144, y: 0 }, { x: 144, y: 96 }),
      room(4, 'West', 0, 36),
      room(5, 'East', 36, 144),
      b18(11, hosted ? 0 : null),
      b18(12, hosted ? 30 : null),
      {
        id: id(10),
        type: 'cabinet_run',
        data: {
          geometry: { hostWallId: BACK.id, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          level: LEVEL,
          attributes: { name: 'Back wall', base: [id(11), id(12)], upper: [] },
        },
      } as ModelObject,
    ];
    const xs = (outline: readonly Point[]) => [
      Math.min(...outline.map((p) => p.x)),
      Math.max(...outline.map((p) => p.x)),
    ];
    const ys = (outline: readonly Point[]) => [
      Math.min(...outline.map((p) => p.y)),
      Math.max(...outline.map((p) => p.y)),
    ];

    it('the countertop stops at the gap: piece A x 0 to 19 1/2, piece B x 28 1/2 to 49 1/2', () => {
      const pieces = traceCountertops(model(true), LEVEL, DEFAULTS);
      expect(pieces.map((p) => xs(p.geometry.outline))).toEqual([
        [0, 19.5],
        [28.5, 49.5],
      ]);
      expect(pieces.map((p) => ys(p.geometry.outline))).toEqual([
        [0, 25.5],
        [0, 25.5],
      ]);
      // With no host the boxes butt: one piece, x 0 to 37 1/2.
      const butted = traceCountertops(model(false), LEVEL, DEFAULTS);
      expect(butted.map((p) => xs(p.geometry.outline))).toEqual([[0, 37.5]]);
    });

    it('the takeoff counts the second box in the room it stands in: East hosted, West with no host', () => {
      const lines = (hosted: boolean) =>
        countTakeoff(model(hosted), SETTINGS)
          .filter((l) => l.item === 'cabinet')
          // EZD-3104: the key also names the host (takeoffCabinetKey); this test reads the code.
          .map((l) => [l.roomName, l.key.split('|')[0], l.qty, l.sourceIds]);
      expect(lines(true)).toEqual([
        ['West', 'B18', 1, [id(11)]],
        ['East', 'B18', 1, [id(12)]],
      ]);
      expect(lines(false)).toEqual([['West', 'B18', 2, [id(11), id(12)]]]);
    });

    it('the code checks read the second box at x 30 to 48', () => {
      const plans = cabinetPlans({ objects: model(true) });
      expect(plans.map((p) => [p.id, xs(p.outline), ys(p.outline)])).toEqual([
        [id(11), [0, 18], [0, 24]],
        [id(12), [30, 48], [0, 24]],
      ]);
      const footprints = cabinetMemberFootprints(model(true), LEVEL);
      expect(footprints.map((f) => [f.id, xs(f.outline)])).toEqual([
        [id(11), [0, 18]],
        [id(12), [30, 48]],
      ]);
    });
  });
});
