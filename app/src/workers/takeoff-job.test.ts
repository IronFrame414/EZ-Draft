// EZD-1611a (AC-EZD-1611a-1; S19 Decision 3; EZD-235b serveJobs): the takeoff job a worker runs returns the fixture
// kitchen and bath's expected lines, reads its settings from Defaults, and answers through serveJobs.
// EZD-1611b: the job now returns the whole takeoff, so the fixture's three New cabinet boxes follow each room's
// room-finish lines (worked by hand: B36 and SB36 in the kitchen run, V30 in the bath vanity run), and the settings
// gain the countertop waste and the wire slack (09i "Slack 15%").
// EZD-3104: a cabinet line's key also names where it sits: the kitchen's north wall (0x13), the bath's east wall (0x16).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { serveJobs, type JobReply, type JobScope } from './serve-jobs';
import {
  TAKEOFF_JOB,
  headerTableOf,
  readSettings,
  runTakeoff,
  takeoffSelectionsOf,
  takeoffSettingsFrom,
} from './takeoff-job';
import { effectiveValue } from '../lib/defaults/values';

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/geometry/src/takeoff/fixtures',
);
const read = (f: string) => JSON.parse(readFileSync(path.join(fixtures, f), 'utf8'));
const model = read('kitchen-bath.model.json') as { objects: unknown[] };
const kb = read('kitchen-bath.expected.json') as {
  settings: Record<string, unknown>;
  lines: { roomId: string | null }[];
};
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const box = (room: number, roomName: string, key: string, id: number) => ({
  roomId: uid(room),
  roomName,
  trade: 'cabinets',
  item: 'cabinet',
  key,
  unit: 'EA',
  qty: 1,
  waste: null,
  total: 1,
  count: null,
  sourceIds: [uid(id)],
});
const of = (room: number) => kb.lines.filter((l) => l.roomId === uid(room));
// EZD-3101: the counter runs over all three boxes and no piece is drawn (worked by hand, as counts.test.ts): kitchen
// 36 + 36 = 72" = 6.0 LF, 72 x 24 = 1,728 sq in = 12.0 SF; bath V30 30" = 2.5 LF, 30 x 21 = 630 sq in = 4.4 SF. No
// countertop waste entered: no area total.
const counter = (room: number, roomName: string, lf: number, sf: number, ids: number[]) => {
  const at = { roomId: uid(room), roomName, trade: 'countertops', key: '', count: null };
  const sourceIds = ids.map(uid);
  return [
    { ...at, item: 'countertop_length', unit: 'LF', qty: lf, waste: null, total: lf, sourceIds },
    {
      ...at,
      item: 'countertop_area',
      unit: 'SF',
      qty: sf,
      waste: { material: 'countertop', pct: null },
      total: null,
      sourceIds,
    },
  ];
};
// EZD-3102: the backsplash on each counter's wall face, worked by hand as counts.test.ts: kitchen SB36 and B36 under
// no wall cabinet, band 36" to 54", less the window's 18" x 18" over SB36: 1,296 - 324 = 972 sq in = 6.8 SF; bath V30
// 30 x 18 = 540 sq in = 3.8 SF. No waste.
const splash = (room: number, roomName: string, wall: number, sf: number, ids: number[]) => ({
  roomId: uid(room),
  roomName,
  trade: 'countertops',
  item: 'backsplash',
  key: `${uid(wall)}:left`,
  unit: 'SF',
  qty: sf,
  waste: null,
  total: sf,
  count: null,
  sourceIds: ids.map(uid),
});
// EZD-3108: the stud and plate lines of the one New wall (0x12, 146.25,0 to 146.25,120: 120" along the Kitchen, no
// opening), worked by hand: 120 / 16 = 7.5, up to 8, + 1 = 9, + 2 x 2 free ends = 13 studs; plates 120 x 3 = 360" =
// 30.0 LF.
const framing = [
  { item: 'studs', unit: 'EA', qty: 13 },
  { item: 'plates', unit: 'LF', qty: 30 },
].map((l) => ({
  roomId: uid(0x31),
  roomName: 'Kitchen',
  trade: 'framing',
  key: '',
  ...l,
  waste: null,
  total: l.qty,
  count: null,
  sourceIds: [uid(0x12)],
}));
const expected = {
  settings: { ...kb.settings, countertopWaste: null, wireSlack: 15 },
  lines: [
    ...of(0x31),
    ...counter(0x31, 'Kitchen', 6, 12, [0x41, 0x42]),
    splash(0x31, 'Kitchen', 0x13, 6.8, [0x42, 0x41]),
    box(0x31, 'Kitchen', `B36|north:${uid(0x13)}`, 0x41),
    box(0x31, 'Kitchen', `SB36|north:${uid(0x13)}`, 0x42),
    ...framing,
    ...of(0x32),
    ...counter(0x32, 'Bath', 2.5, 4.4, [0x44]),
    splash(0x32, 'Bath', 0x16, 3.8, [0x44]),
    box(0x32, 'Bath', `V30|east:${uid(0x16)}`, 0x44),
    ...of(0x33),
  ],
};

describe('EZD-1611a takeoff job', () => {
  it('returns the expected-quantity JSON for the fixture kitchen and bath', () => {
    expect(runTakeoff({ objects: model.objects, settings: expected.settings, scope: 'new' })).toEqual(
      expected.lines,
    );
  });

  it('leaves out an object that does not parse and refuses input that is not a job', () => {
    const broken = [...model.objects, { id: 'x', type: 'wall', schema_version: 7, data: {} }];
    expect(runTakeoff({ objects: broken, settings: expected.settings, scope: 'new' })).toEqual(expected.lines);
    expect(() => runTakeoff(null)).toThrow('takeoff_input');
    expect(() => runTakeoff({ objects: model.objects })).toThrow('takeoff_input');
  });

  it('reads the formulas table numbers from Defaults, and an unset waste stays unset', () => {
    // A company that has entered only tile waste, the straight pattern and a 4 x 12 sheet.
    const stored = { waste_tile: 10, pattern_straight: 0, drywall_sheet: '4x12' };
    expect(takeoffSettingsFrom((k) => effectiveValue(k, stored))).toEqual({
      // EZD-3106: drywall waste defaults to 12% (2.5D build spec "Takeoff > Building materials").
      waste: { tile: 10, drywall: 12, paint: null, trim: null },
      pattern: { straight: 0, diagonal: null, herringbone: null },
      tileBoxSqFt: 10,
      drywallSheetSqFt: 48,
      paintCoats: 2,
      paintSqFtPerGallon: 350,
      // EZD-3106: plank 10%, tile on a diagonal 15%, studs at 16".
      plankWaste: 10,
      tileDiagonalWaste: 15,
      studSpacingIn: 16,
      // EZD-3109: no header table until the owner enters one.
      headerTable: [],
      countertopWaste: null,
      wireSlack: 15,
      // EZD-3102: the backsplash set height, 18" (84" wall cabinet top - 30" box - 36" counter top).
      backsplashHeightIn: 18,
      // EZD-1611c: the ACT rows' defaults (09i: waste 5%, mains and hanger wire at 4 ft; minimum border 1/2).
      actWaste: 5,
      actMainSpacingIn: 48,
      hangerSpacingIn: 48,
      actMinBorder: '1/2',
    });
    // A countertop waste and a wire slack entered are read as typed; 0 slack stays 0.
    const more = { ...stored, waste_countertop: 10, wire_slack: 0 };
    expect(takeoffSettingsFrom((k) => effectiveValue(k, more))).toMatchObject({
      countertopWaste: 10,
      wireSlack: 0,
    });
    // EZD-3102: a backsplash height entered is read as typed; 0 is not a usable height and reads the 18" default.
    expect(takeoffSettingsFrom((k) => effectiveValue(k, { backsplash_height: 24 }))).toMatchObject({
      backsplashHeightIn: 24,
    });
    expect(takeoffSettingsFrom(() => 0)).toMatchObject({ backsplashHeightIn: 18 });
  });

  it('EZD-3102: a backsplash height sent with the job reaches the takeoff', () => {
    // 24" above the 36" counter top: band 36 to 60. Kitchen: SB36 and B36 72 x 24 = 1,728 sq in, less the window over
    // SB36's 74.25-92.25 (sill 36, top 84, so the whole band): 18 x 24 = 432; 1,296 sq in = 9.0 SF. Bath: V30 30 x 24 =
    // 720 sq in = 5.0 SF.
    const lines = runTakeoff({
      objects: model.objects,
      settings: { ...expected.settings, backsplashHeightIn: 24 },
      scope: 'new',
    }) as { item: string; roomName: string | null; qty: number }[];
    expect(
      lines.filter((l) => l.item === 'backsplash').map((l) => [l.roomName, l.qty]),
    ).toEqual([
      ['Kitchen', 9],
      ['Bath', 5],
    ]);
  });

  it('EZD-1611c reads the ACT numbers from Defaults and returns the ACT fixture lines', () => {
    const act = read('act.expected.json') as { settings: Record<string, unknown>; lines: unknown[] };
    const actModel = read('act.model.json') as { objects: unknown[] };
    const settings = takeoffSettingsFrom((k) => effectiveValue(k, {}));
    expect(runTakeoff({ objects: actModel.objects, settings, scope: 'new' })).toEqual(act.lines);
    const typed = { act_waste: 10, act_main_spacing: 24, hanger_wire_spacing: 72, act_min_border: '1/3' };
    expect(takeoffSettingsFrom((k) => effectiveValue(k, typed))).toMatchObject({
      actWaste: 10,
      actMainSpacingIn: 24,
      hangerSpacingIn: 72,
      actMinBorder: '1/3',
    });
  });

  it('answers the job through serveJobs as a worker would', async () => {
    const replies: JobReply[] = [];
    const scope: JobScope = { onmessage: null, postMessage: (m) => replies.push(m) };
    serveJobs(scope, { [TAKEOFF_JOB]: (input) => runTakeoff(input) });
    scope.onmessage!({
      data: {
        id: 1,
        kind: TAKEOFF_JOB,
        input: { objects: model.objects, settings: expected.settings, scope: 'new' },
      },
    });
    scope.onmessage!({ data: { id: 2, kind: TAKEOFF_JOB, input: {} } });
    await new Promise((r) => setTimeout(r, 0));
    expect([...replies].sort((a, b) => a.id - b.id)).toEqual([
      { id: 1, ok: true, output: expected.lines },
      { id: 2, ok: false, error: 'worker.job_failed' },
    ]);
  });
});

// EZD-2179 (AC-EZD-2179-1, -2; 09i Floor tile): the worker's job carries the catalog items' coverage per box through
// to the takeoff. Kitchen floor 118.8 SF with tile waste (fixtures/kitchen-bath.md line 1); its floor finish at
// 15 SF per box: 118.8 / 15 = 7.92 -> 8 boxes, where the Defaults 10 SF gives 12.
describe('EZD-2179 takeoff job coverage per box', () => {
  const TILE = uid(0x901);
  const withFloorFinish = model.objects.map((o) => {
    const s = o as { id: string; data: { attributes: Record<string, unknown> } };
    return s.id === uid(0x31)
      ? { ...s, data: { ...s.data, attributes: { ...s.data.attributes, floorFinishItemId: TILE } } }
      : o;
  });
  const kitchenFloor = (lines: unknown[]) =>
    (lines as { roomId: string | null; item: string; count: { value: number | null } | null }[]).find(
      (l) => l.roomId === uid(0x31) && l.item === 'floor_tile',
    )?.count?.value;

  it('divides by the item coverage the settings carry, keyed without regard to case', () => {
    const settings = { ...expected.settings, tileBoxSqFtByItem: { [TILE.toUpperCase()]: 15 } };
    expect(kitchenFloor(runTakeoff({ objects: withFloorFinish, settings }))).toBe(8);
  });

  it('drops coverage values that are not numbers above 0, and a missing map is the Defaults', () => {
    const bad = { ...expected.settings, tileBoxSqFtByItem: { [TILE]: 'fifteen' } };
    expect(kitchenFloor(runTakeoff({ objects: withFloorFinish, settings: bad }))).toBe(12);
    const zero = { ...expected.settings, tileBoxSqFtByItem: { [TILE]: 0 } };
    expect(kitchenFloor(runTakeoff({ objects: withFloorFinish, settings: zero }))).toBe(12);
    expect(kitchenFloor(runTakeoff({ objects: withFloorFinish, settings: expected.settings }))).toBe(12);
  });
});

// EZD-3106 (AC-EZD-3106-1, AC-EZD-3106-2; 2.5D build spec "Takeoff > Building materials": drywall waste 12%, plank 10%, tile on a
// diagonal 15%, studs at 16", 2 coats, 350 SF per gallon): the six Defaults reach the takeoff, changed or not.
describe('EZD-3106 waste factors and spacings reach the takeoff', () => {
  const changed = {
    waste_drywall: 0,
    waste_lvp: 8,
    waste_tile_diagonal: 20,
    stud_spacing: 24,
    paint_coats: 3,
    paint_coverage: 400,
    waste_paint: 0,
  };

  it('a company that entered nothing reads the spec values', () => {
    expect(takeoffSettingsFrom((k) => effectiveValue(k, {}))).toMatchObject({
      waste: { drywall: 12 },
      plankWaste: 10,
      tileDiagonalWaste: 15,
      studSpacingIn: 16,
      paintCoats: 2,
      paintSqFtPerGallon: 350,
    });
  });

  it('a changed value is read as entered and survives the trip to the worker', () => {
    const settings = takeoffSettingsFrom((k) => effectiveValue(k, changed));
    expect(settings).toMatchObject({
      waste: { drywall: 0, paint: 0 },
      plankWaste: 8,
      tileDiagonalWaste: 20,
      studSpacingIn: 24,
      paintCoats: 3,
      paintSqFtPerGallon: 400,
    });
    expect(readSettings(JSON.parse(JSON.stringify(settings)))).toEqual({ ...settings, tileBoxSqFtByItem: {} });
  });

  it('the drywall and paint lines use the changed waste, coats and coverage', () => {
    type L = { item: string; qty: number; waste: { pct: number | null } | null; total: number | null };
    type C = { count: { unit: string; value: number | null } | null };
    const run = (stored: Record<string, unknown>) =>
      runTakeoff({
        objects: model.objects,
        settings: takeoffSettingsFrom((k) => effectiveValue(k, stored)),
        scope: 'new',
      }) as (L & C)[];
    const byDefault = run({}).filter((l) => l.item === 'drywall');
    expect(byDefault.length).toBeGreaterThan(0);
    for (const l of byDefault) expect(l.waste?.pct).toBe(12);
    const lines = run(changed);
    const drywall = lines.filter((l) => l.item === 'drywall');
    expect(drywall.length).toBe(byDefault.length);
    for (const l of drywall) {
      expect(l.waste?.pct).toBe(0);
      expect(l.total).toBe(l.qty);
    }
    // Paint gallons = SF x coats / coverage (paint waste 0), rounded up to whole gallons.
    const paint = lines.filter((l) => l.item === 'paint_walls');
    expect(paint.length).toBeGreaterThan(0);
    for (const l of paint) expect(l.count?.value).toBe(Math.ceil((l.qty * 3) / 400));
  });
});

// EZD-3109 (AC-EZD-3109-1, -2): the Defaults header table reaches the takeoff, on the way to the worker too.
describe('EZD-3109 the header table in the takeoff settings', () => {
  const table = [
    { width: 36, size: 'A' },
    { width: 72, size: 'B' },
  ];

  it('reads the stored rows, and survives the trip to the worker', () => {
    const settings = takeoffSettingsFrom((k) => effectiveValue(k, { header_table: table }));
    expect(settings.headerTable).toEqual(table);
    expect(readSettings(JSON.parse(JSON.stringify(settings))).headerTable).toEqual(table);
  });

  it('reads no table when none is entered or the rows do not hold', () => {
    expect(takeoffSettingsFrom((k) => effectiveValue(k, {})).headerTable).toEqual([]);
    expect(headerTableOf(null)).toEqual([]);
    expect(
      headerTableOf([
        { width: 72, size: 'B' },
        { width: 36, size: 'A' },
      ]),
    ).toEqual([]);
    expect(headerTableOf([{ width: 36, size: ' ' }])).toEqual([]);
    expect(headerTableOf([{ width: 0, size: 'A' }])).toEqual([]);
  });
});

// EZD-3134 (AC-EZD-3134-1 to -4): the job reads the selections map (names and kinds only) and passes it to the takeoff.
describe('EZD-3134 the selections map', () => {
  const SEL = '00000000-0000-4000-8000-00000000a0a1';
  const settings = takeoffSettingsFrom((k) => effectiveValue(k, {}));
  // The fixture's first room wears SEL on its floor.
  const withFloor = (): unknown[] => {
    let done = false;
    return model.objects.map((o) => {
      const s = o as { type: string; data: { attributes: Record<string, unknown> } };
      if (done || s.type !== 'room') return o;
      done = true;
      return {
        ...s,
        data: {
          ...s.data,
          attributes: { ...s.data.attributes, materials: { floor: { selectionId: SEL } } },
        },
      };
    });
  };
  const selLines = (selections: unknown) =>
    runTakeoff({ objects: withFloor(), settings, selections }).filter((l) => l.trade === 'selections');

  it('gives a material line named by the selection, and none without the map', () => {
    const lines = selLines({ [SEL.toUpperCase()]: { name: 'Oak plank', kind: 'tile_plank' } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      item: 'selection_material',
      key: `${SEL}:sf`,
      name: 'Oak plank',
      unit: 'SF',
      roomId: null,
    });
    expect(selLines(undefined)).toEqual([]);
  });

  it('leaves out a row that is not a name and a known kind, and takes nothing else from a row', () => {
    expect(takeoffSelectionsOf({ a: { name: 'A', kind: 'paint' }, b: { kind: 'color' }, c: 3 })).toEqual({});
    expect(
      takeoffSelectionsOf({ D: { name: 'D', kind: 'color', price: 12, link: 'https://x.test' } }),
    ).toEqual({ d: { name: 'D', kind: 'color' } });
    expect(selLines({ [SEL]: { name: 'Oak', kind: 'paint' } })).toEqual([]);
  });
});
