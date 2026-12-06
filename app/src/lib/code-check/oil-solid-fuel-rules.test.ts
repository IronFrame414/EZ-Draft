// EZD-657 (Q-0789; phase-57 EZD-657; AC-EZD-657-1 to -3; vault/build/assumptions/EZD-657.md): the oil, solid-fuel and
// boiler rules switched on. Expected values come from the catalog's check text (vault/spec/code-rules.json): M-098
// "Doors may not swing within 12 in. horizontally of a vent terminal"; the Reminders' applies_to name their kinds.
//
// The house: room A (0,0)-(120,120) with walls 1 to 4 drawn around it; wall 1 runs (0,0) to (120,0), its body y -4.5 to
// 0 (the room is on its left, so its outside face is y = -4.5). The exterior door on wall 1: 32 in. wide at x = 60,
// hand left, swing right, so (door symbol, EZD-204b) its hinge is at the low end x = 60 - 16 = 44 on the outside face
// y = -4.5, and its leaf sweeps outward from the closed position (44,-4.5)-(76,-4.5) to (44,-36.5). A vent terminal on
// the outside face at x = 87 is 87 - 76 = 11 in. from the swing; at x = 88, 12 in.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { notCheckedRuleIds } from './not-checked';
import { OIL_SOLID_NEED } from './oil-solid-fuel-rules';
import { appRuleRegistry } from './registry';
import { en } from '../../server/messages/catalogs/en';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const W1 = uid(1);
const ROOM_A = uid(100);
const UNIT = uid(657);
const DOOR = uid(658);

const house = (): ModelObject[] => {
  const r = roomObj(ROOM_A, rect(120, 120), 'Room', F1);
  return [
    ...chain(1, rect(120, 120)).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject),
    { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'living' } } } as ModelObject,
  ];
};

type Attrs = { fuel?: string | null; directVent?: boolean | null; ventTerminal?: { point: Point; hostWallId: string | null } | null };
const unit = (kind: string, a: Attrs = {}, status = 'new', id = UNIT): ModelObject =>
  ({
    id,
    type: 'hvac',
    data: {
      geometry: { center: { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: { kind, width: 30, depth: 30, ...a },
    },
  }) as unknown as ModelObject;
const terminalAt = (x: number) => ({ point: { x, y: -4.5 }, hostWallId: W1 });
const door = (status = 'existing'): ModelObject =>
  ({
    id: DOOR,
    type: 'opening',
    data: {
      geometry: { center: { x: 60, y: 0 }, hostWallId: W1, axis: null },
      status,
      level: F1,
      attributes: {
        kind: 'door', width: 32, height: 80, roughOpening: { width: 34, height: 82 }, sillHeight: 0, swing: 'right',
        hand: 'left', impactRating: 'not_rated', shutterType: null, roughOpeningMode: 'auto',
      },
    },
  }) as unknown as ModelObject;
const masonryFireplace = (): ModelObject =>
  ({
    id: uid(659),
    type: 'fireplace',
    data: {
      geometry: { center: { x: 100, y: 100 }, axis: { x: 1, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: {
        construction: 'masonry', fuel: 'wood', openingWidth: 36, openingHeight: 30, hearthFront: 16, hearthSides: 8,
        chimney: 'masonry', surround: 'tile', glassDoors: false, exteriorAir: false, fireboxDepth: null, rumford: null,
        hearthThickness: null, extensionThickness: null, fireboxFloorAbove: null, mantelHeight: null,
        mantelProjection: null, nearestTrim: null, manufacturerModel: null,
      },
    },
  }) as unknown as ModelObject;

const OIL_SOLID = ['M-090', 'M-091', 'M-092', 'M-093', 'M-094', 'M-095', 'M-096'];
const ALL = ['M-025', 'M-029', 'M-030', 'M-043', ...OIL_SOLID, 'M-097', 'M-098', 'M-099', 'M-104'];
const shown = (results: CheckResult[]) => ALL.filter((id) => of(results, id).length > 0);

describe('EZD-657 AC-EZD-657-1 M-098: an exterior door swing near an appliance vent terminal', () => {
  it('a terminal 11 in. from the swing warns, 12 in. passes', () => {
    const near = of(run([...house(), door(), unit('oil_furnace', { ventTerminal: terminalAt(87) })]), 'M-098');
    expect(near).toEqual([
      expect.objectContaining({ status: 'fail', type: 'needs_data', objectId: UNIT, values: { distanceIn: 11, minIn: 12 } }),
    ]);
    expect(of(run([...house(), door(), unit('oil_furnace', { ventTerminal: terminalAt(88) })]), 'M-098')).toEqual([]);
  });

  it('with no vent terminal placed it cannot check and names the vent terminal', () => {
    const results = of(run([...house(), door(), unit('oil_furnace')]), 'M-098');
    expect(results).toEqual([expect.objectContaining({ status: 'cannot_check', need: OIL_SOLID_NEED.ventTerminal })]);
    // The inspector's own word for the field (office.inspector.fuel.vent_terminal).
    expect(Object.values(en)).toContain(OIL_SOLID_NEED.ventTerminal);
  });

  it('also runs on an Existing appliance when a New exterior door is drawn near its terminal; not on a gas one', () => {
    const existing = unit('oil_furnace', { ventTerminal: terminalAt(87) }, 'existing');
    expect(of(run([...house(), door('new'), existing]), 'M-098')).toHaveLength(1);
    expect(of(run([...house(), door(), existing]), 'M-098')).toEqual([]);
    // A gas furnace's terminal is G-063's (G2426.7.1), not M-098's.
    expect(of(run([...house(), door(), unit('gas_furnace', { ventTerminal: terminalAt(87) })]), 'M-098')).toEqual([]);
  });

  it('a pellet stove asks for its terminal; a wood stove (chimney vented) only once one is placed', () => {
    expect(of(run([...house(), unit('solid_fuel_stove', { fuel: 'pellet' })]), 'M-098')).toHaveLength(1);
    expect(of(run([...house(), unit('solid_fuel_stove', { fuel: 'wood' })]), 'M-098')).toEqual([]);
    expect(
      of(run([...house(), door(), unit('solid_fuel_stove', { fuel: 'wood', ventTerminal: terminalAt(87) })]), 'M-098'),
    ).toEqual([expect.objectContaining({ status: 'fail', values: { distanceIn: 11, minIn: 12 } })]);
  });
});

describe('EZD-657 AC-EZD-657-2 the Reminders appear for their kinds and fuels', () => {
  const reminders = (results: CheckResult[]) =>
    shown(results).filter((id) => of(results, id).every((r) => r.status === 'reminder'));

  it('M-030 and M-090 to M-095 for a New wood or pellet stove', () => {
    for (const fuel of ['wood', 'pellet']) {
      const results = run([...house(), unit('solid_fuel_stove', { fuel })]);
      for (const id of ['M-030', 'M-090', 'M-091', 'M-092', 'M-093', 'M-094', 'M-095']) {
        expect(of(results, id), `${fuel} ${id}`).toEqual([expect.objectContaining({ status: 'reminder', objectId: UNIT })]);
      }
      expect(of(results, 'M-025'), fuel).toEqual([]);
      expect(of(results, 'M-104'), fuel).toEqual([]);
    }
  });

  it('M-025 for an oil furnace; M-029 for an oil wall furnace', () => {
    expect(reminders(run([...house(), unit('oil_furnace')]))).toEqual(['M-025', ...OIL_SOLID]);
    expect(reminders(run([...house(), unit('oil_wall_furnace')]))).toEqual(['M-029', ...OIL_SOLID]);
  });

  it('M-043 for a fireplace stove (not M-090: fireplace stoves are its exception)', () => {
    const r = reminders(run([...house(), unit('fireplace_stove')]));
    expect(r).toEqual(['M-043', ...OIL_SOLID.filter((id) => id !== 'M-090')]);
  });

  it('M-104 for a boiler, whatever its fuel; an oil boiler also brings the oil Reminders', () => {
    expect(reminders(run([...house(), unit('boiler', { fuel: 'natural_gas' })]))).toEqual(['M-104']);
    expect(reminders(run([...house(), unit('boiler')]))).toEqual(['M-104']);
    expect(reminders(run([...house(), unit('boiler', { fuel: 'oil' })]))).toEqual([...OIL_SOLID, 'M-104']);
  });

  it('M-090 not for a direct-vent appliance; M-097 for an oil or pellet side-wall terminal that is not direct-vent', () => {
    expect(of(run([...house(), unit('oil_furnace', { directVent: true })]), 'M-090')).toEqual([]);
    expect(of(run([...house(), unit('oil_furnace', { ventTerminal: terminalAt(30) })]), 'M-097')).toHaveLength(1);
    expect(of(run([...house(), unit('oil_furnace', { ventTerminal: terminalAt(30), directVent: true })]), 'M-097')).toEqual([]);
    expect(of(run([...house(), unit('solid_fuel_stove', { fuel: 'wood', ventTerminal: terminalAt(30) })]), 'M-097')).toEqual([]);
  });

  it('M-099 for a New oil or solid-fuel appliance where a fireplace has a masonry chimney', () => {
    expect(of(run([...house(), masonryFireplace(), unit('solid_fuel_stove', { fuel: 'wood' })]), 'M-099')).toHaveLength(1);
    expect(of(run([...house(), unit('solid_fuel_stove', { fuel: 'wood' })]), 'M-099')).toEqual([]);
  });

  it('none appears without its kind: a gas furnace, an electric boiler-free house, an Existing stove', () => {
    expect(shown(run(house()))).toEqual([]);
    expect(shown(run([...house(), unit('gas_furnace'), unit('air_handler', {}, 'new', uid(660))]))).toEqual([]);
    expect(shown(run([...house(), unit('infrared_heater', { fuel: 'natural_gas' })]))).toEqual([]);
    expect(shown(run([...house(), unit('solid_fuel_stove', { fuel: 'wood' }, 'existing')]))).toEqual([]);
  });

  it('each Reminder is shown once with two of its kind', () => {
    const results = run([...house(), unit('oil_furnace'), unit('oil_furnace', {}, 'new', uid(661))]);
    for (const id of ['M-025', ...OIL_SOLID]) expect(of(results, id), id).toHaveLength(1);
  });
});

describe('EZD-657 AC-EZD-657-3 none of these is in the Not checked line', () => {
  it('for either edition, and each runs in a project holding the kinds', () => {
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      expect(ALL.filter((id) => listed.has(id)), edition).toEqual([]);
      const results = run(
        [
          ...house(),
          door(),
          masonryFireplace(),
          unit('oil_furnace', { ventTerminal: terminalAt(87) }),
          unit('oil_wall_furnace', {}, 'new', uid(662)),
          unit('solid_fuel_stove', { fuel: 'pellet' }, 'new', uid(663)),
          unit('fireplace_stove', {}, 'new', uid(664)),
          unit('boiler', { fuel: 'oil' }, 'new', uid(665)),
        ],
        edition,
      );
      expect(shown(results), edition).toEqual(ALL);
    }
  });
});
