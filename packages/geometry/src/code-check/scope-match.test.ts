// EZD-641 (AC-EZD-641-1..3): the scope of work match check. Expected results come from the acceptance criteria,
// Q-0180 ("Scope and drawings must agree both ways"), Q-0764 (ticked trades against New or Demo objects of the
// trade; a mismatch is a warning), Q-0779 (the same for Reflected ceiling plan) and the Settled rows of
// vault/build/assumptions/EZD-641.md (what counts as drawn; nothing ticked and nothing drawn gives no result;
// existing objects that are not altered do not count).
import { describe, expect, it } from 'vitest';
import type { ModelObject, ObjectStatus } from '../schema';
import { drawnScopeTrades, scopeMatchResults, SCOPE_MATCH_RULE_IDS } from './scope-match';

const FBC9 = 'fbc9_nec2023';
const PROJECT = '00000000-0000-4000-8000-0000000a6410';
const LEVEL = '00000000-0000-4000-8000-0000000a6411';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const device = (kind: string, status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'device',
    data: { geometry: { point: { x: 10, y: 10 } }, status, level: LEVEL, attributes: { kind } },
  }) as ModelObject;
const circuit = (status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'circuit',
    data: {
      status,
      level: LEVEL,
      attributes: {
        panel: nextId(),
        space: 1,
        poles: 1,
        name: 'Kitchen',
        breaker: 20,
        protection: null,
        dedicated: false,
        load: 0,
      },
    },
  }) as ModelObject;
const fixture = (kind: string, status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'fixture',
    data: {
      geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      status,
      level: LEVEL,
      attributes: { kind, width: 20, depth: 28 },
    },
  }) as ModelObject;
const utility = (kind: string, status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'utility_point',
    data: {
      geometry: { point: { x: 0, y: 0 } },
      status,
      level: LEVEL,
      attributes: {
        kind,
        volts: kind === 'electric' ? 120 : null,
        amps: kind === 'electric' ? 20 : null,
        servesObjectId: null,
      },
    },
  }) as ModelObject;
const hvac = (kind: string, mount: 'ceiling' | 'plan', status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'hvac',
    data: {
      geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      status,
      level: LEVEL,
      attributes: { kind, width: 12, depth: 12, mount },
    },
  }) as ModelObject;
const soffit = (status: ObjectStatus = 'new') =>
  ({
    id: nextId(),
    type: 'soffit',
    data: {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 24, y: 0 },
          { x: 24, y: 24 },
        ],
      },
      status,
      level: LEVEL,
      attributes: { dropHeight: 12 },
    },
  }) as ModelObject;

const check = (objects: ModelObject[], ticked: string[]) =>
  scopeMatchResults({ model: { objects }, projectId: PROJECT, edition: FBC9, ticked });
const ids = (objects: ModelObject[], ticked: string[]) => check(objects, ticked).map((r) => r.ruleId);

const R = SCOPE_MATCH_RULE_IDS;

describe('EZD-641 scope of work match check', () => {
  it('AC-EZD-641-1: Electrical ticked and no electrical drawn gives a warning', () => {
    const out = check([], ['electrical']);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      ruleId: R.electrical.tickedNotDrawn,
      status: 'fail',
      severity: 'warning',
      objectId: PROJECT,
      objectType: 'project',
      edition: FBC9,
    });
  });

  it('AC-EZD-641-2: electrical drawn with Electrical unticked gives a warning', () => {
    const out = check([device('receptacle_duplex')], []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      ruleId: R.electrical.drawnNotTicked,
      status: 'fail',
      severity: 'warning',
      objectId: PROJECT,
    });
  });

  it('AC-EZD-641-3: ceiling work drawn with Reflected ceiling plan unticked gives a warning', () => {
    const out = check([soffit()], []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ruleId: R.rcp.drawnNotTicked, status: 'fail', severity: 'warning' });
  });

  it('AC-EZD-641-3: Reflected ceiling plan ticked with no ceiling work drawn gives a warning', () => {
    const out = check([], ['rcp']);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ruleId: R.rcp.tickedNotDrawn, status: 'fail', severity: 'warning' });
  });

  it('ticked and drawn agree: no result', () => {
    expect(check([device('receptacle_duplex')], ['electrical'])).toEqual([]);
    expect(check([soffit()], ['rcp'])).toEqual([]);
  });

  it('nothing ticked and nothing drawn gives no result (Settled "Empty scope of work")', () => {
    expect(check([], [])).toEqual([]);
  });

  it('existing objects that are not altered do not count as drawn (Settled "Drawn for a trade")', () => {
    const existing = [device('receptacle_duplex', 'existing'), fixture('toilet', 'existing')];
    expect(check(existing, [])).toEqual([]);
    expect(ids(existing, ['electrical'])).toEqual([R.electrical.tickedNotDrawn]);
  });

  it('a Demo object counts as drawn (Q-0764 "New or Demo objects of that trade")', () => {
    expect(ids([device('receptacle_duplex', 'demo')], [])).toEqual([R.electrical.drawnNotTicked]);
    expect(check([device('receptacle_duplex', 'demo')], ['electrical'])).toEqual([]);
  });

  it('Plumbing and Mechanical are compared both ways as Electrical is (Q-0764)', () => {
    expect(ids([], ['plumbing'])).toEqual([R.plumbing.tickedNotDrawn]);
    expect(ids([fixture('toilet')], [])).toEqual([R.plumbing.drawnNotTicked]);
    expect(ids([], ['mechanical'])).toEqual([R.mechanical.tickedNotDrawn]);
    expect(ids([hvac('air_handler', 'plan')], [])).toEqual([R.mechanical.drawnNotTicked]);
    expect(check([fixture('toilet'), hvac('air_handler', 'plan')], ['plumbing', 'mechanical'])).toEqual([]);
  });

  it('each trade and direction has its own rule id, so each is accepted on its own', () => {
    const all = Object.values(R).flatMap((x) => [x.tickedNotDrawn, x.drawnNotTicked]);
    expect(new Set(all).size).toBe(8);
  });

  it('drawn trades follow the Settled rows', () => {
    const none = { electrical: false, plumbing: false, mechanical: false, rcp: false };
    const drawn = (o: ModelObject) => drawnScopeTrades({ objects: [o] });
    // Electrical: devices, circuits, panel.
    expect(drawn(device('switch_single'))).toEqual({ ...none, electrical: true });
    expect(drawn(circuit())).toEqual({ ...none, electrical: true });
    // Plumbing: plumbing fixtures, water or drain utility points; an appliance or a gas point is not plumbing.
    expect(drawn(fixture('sink'))).toEqual({ ...none, plumbing: true });
    expect(drawn(utility('water'))).toEqual({ ...none, plumbing: true });
    expect(drawn(utility('drain'))).toEqual({ ...none, plumbing: true });
    expect(drawn(fixture('refrigerator'))).toEqual(none);
    expect(drawn(utility('gas'))).toEqual(none);
    // Mechanical: HVAC objects. Ceiling HVAC is ceiling work too.
    expect(drawn(hvac('condenser', 'plan'))).toEqual({ ...none, mechanical: true });
    expect(drawn(hvac('supply', 'ceiling'))).toEqual({ ...none, mechanical: true, rcp: true });
    // Ceiling work: a light, fan, detector or speaker is ceiling work and electrical; a soffit is ceiling only.
    expect(drawn(device('recessed_light'))).toEqual({ ...none, electrical: true, rcp: true });
    expect(drawn(device('ceiling_fan'))).toEqual({ ...none, electrical: true, rcp: true });
    expect(drawn(device('smoke_detector'))).toEqual({ ...none, electrical: true, rcp: true });
    expect(drawn(device('speaker'))).toEqual({ ...none, electrical: true, rcp: true });
    expect(drawn(soffit())).toEqual({ ...none, rcp: true });
  });

  it('a new ceiling fan with nothing ticked warns for Electrical and for Reflected ceiling plan', () => {
    expect(ids([device('ceiling_fan')], [])).toEqual([R.electrical.drawnNotTicked, R.rcp.drawnNotTicked]);
  });
});
