// EZD-672 (AC-EZD-672-1 to -4; Q-0791; vault/build/assumptions/EZD-672.md Settled rows): the EV charger's code rules
// run in the app's registry. Expected values come from the catalog's check text and notes (vault/spec/code-rules.json
// NE4-087 "over 16 A or over 120 V", NE4-088 "48 A charger = 60 A circuit; 40 A charger = 50 A", NE4-090 "over 60 A",
// NE4-092 "18 in. ... indoors ... 24 in. ... outdoors", NE2-061 "50 A or less") and the acceptance criteria, never from
// running the code. A pass gives no result. Model inches, y up.
import {
  NOT_DRAWN,
  RULE_NEEDS,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { F1, roomObj, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { checkDetail } from '../../editor/check/CheckResultsPanel';
import { en } from '../../server/messages/catalogs/en';
import { createT } from '../messages/t';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC9 = 'fbc9_nec2023';
const FBC8 = 'fbc8_nec2020';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects } as never, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string, objectId?: string) =>
  results.filter((r) => r.ruleId === id && (objectId === undefined || r.objectId === objectId));

const P = uid(200);
const C1 = uid(300);
const EV = uid(700);
const EV2 = uid(701);
const REC = uid(702);
const DISC = uid(703);
const GARAGE = uid(100);

// A 240 x 240 Garage, x 0 to 240, y 0 to 240. Inside: (120, 120). Outside every room: (1000, 1000), far beyond the
// 3 in. a device reaches a room outline from.
const IN: Point = { x: 120, y: 120 };
const OUT: Point = { x: 1000, y: 1000 };
function garage(roomType = 'garage'): ModelObject {
  const r = roomObj(GARAGE, [{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 240 }, { x: 0, y: 240 }], 'Garage');
  return { ...r, data: { ...r.data, attributes: { ...r.data.attributes, roomType } } } as unknown as ModelObject;
}

function panel(): ModelObject {
  return {
    id: P,
    type: 'panel',
    data: {
      geometry: { point: { x: -50, y: -50 } },
      status: 'existing',
      level: F1,
      attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
    },
  } as unknown as ModelObject;
}
function circuit(id: string, breaker: number, o: { poles?: 1 | 2; protection?: 'gfci' | null } = {}): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: 'new',
      level: F1,
      attributes: {
        panel: P,
        space: 1,
        poles: o.poles ?? 2,
        name: 'EV',
        breaker,
        protection: o.protection ?? null,
        dedicated: false,
        load: 0,
      },
    },
  } as unknown as ModelObject;
}

type EvOpts = {
  id?: string;
  at?: Point;
  status?: string;
  circuit?: string | null;
  protection?: 'gfci' | null;
  connection?: 'hardwired' | 'receptacle' | null;
  volts?: 120 | 240 | null;
  outputAmps?: number | null;
  loadManagement?: 'none' | 'ems' | 'adjustable_setting' | null;
  holsterHeight?: number | null;
  inUseCover?: boolean | null;
};
function charger(o: EvOpts = {}): ModelObject {
  const attributes: Values = {
    kind: 'ev_charger',
    circuit: o.circuit === undefined ? C1 : o.circuit,
    protection: o.protection ?? null,
    connection: o.connection === undefined ? 'hardwired' : o.connection,
    volts: o.volts === undefined ? 240 : o.volts,
    outputAmps: o.outputAmps === undefined ? 40 : o.outputAmps,
    loadManagement: o.loadManagement === undefined ? 'none' : o.loadManagement,
    holsterHeight: o.holsterHeight === undefined ? 36 : o.holsterHeight,
    inUseCover: o.inUseCover === undefined ? null : o.inUseCover,
  };
  return {
    id: o.id ?? EV,
    type: 'device',
    data: { geometry: { point: o.at ?? IN }, status: o.status ?? 'new', level: F1, attributes },
  } as unknown as ModelObject;
}
const receptacle = (circuitId = C1): ModelObject =>
  ({
    id: REC,
    type: 'device',
    data: { geometry: { point: { x: 60, y: 60 } }, status: 'existing', level: F1, attributes: { kind: 'receptacle_duplex', circuit: circuitId } },
  }) as unknown as ModelObject;
const disconnect = (lockable: boolean | null, circuitId?: string): ModelObject =>
  ({
    id: DISC,
    type: 'device',
    data: {
      geometry: { point: { x: 130, y: 120 } },
      status: 'new',
      level: F1,
      attributes: { kind: 'disconnect', servesObjectId: EV, lockable, ...(circuitId ? { circuit: circuitId } : {}) },
    },
  }) as unknown as ModelObject;

// A New charger in the garage on its own 50 A two-pole circuit, everything set: the base every case changes one thing of.
const base = (o: EvOpts = {}, breaker = 50): ModelObject[] => [garage(), panel(), circuit(C1, breaker), charger(o)];

// ---------------------------------------------------------------------------------------------------------------

describe('AC-EZD-672-1: NE4-087 individual branch circuit, by edition', () => {
  // 120 V and 16 A is not over 16 A nor over 120 V (625.40, 2023).
  const small = { volts: 120 as const, outputAmps: 16 };
  it('9th: a 120 V 16 A charger sharing its circuit with a receptacle passes; a 240 V one warns', () => {
    expect(of(run([...base(small, 20), receptacle()]), 'NE4-087')).toEqual([]);
    expect(of(run([...base({ volts: 240, outputAmps: 16 }, 20), receptacle()]), 'NE4-087')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'individual_circuit', others: 1 }) }),
    ]);
  });

  it('9th: two 240 V chargers on one circuit with Energy management system pass; with None they warn', () => {
    const two = (lm: 'ems' | 'none') => [
      ...base({ loadManagement: lm }),
      charger({ id: EV2, at: { x: 150, y: 120 }, loadManagement: lm }),
    ];
    expect(of(run(two('ems')), 'NE4-087')).toEqual([]);
    expect(of(run(two('none')), 'NE4-087').map((r) => r.objectId).sort()).toEqual([EV, EV2].sort());
  });

  it('8th: the 120 V 16 A charger sharing its circuit warns, and so do the two managed chargers', () => {
    expect(of(run([...base(small, 20), receptacle()], FBC8), 'NE4-087')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail' }),
    ]);
    const managed = [...base({ loadManagement: 'ems' }), charger({ id: EV2, at: { x: 150, y: 120 }, loadManagement: 'ems' })];
    expect(of(run(managed, FBC8), 'NE4-087')).toHaveLength(2);
  });

  it('a disconnect on the charger’s circuit is not another outlet', () => {
    // A 61 A charger with the lockable disconnect NE4-090 asks for, on the same circuit: no NE4-087 at either edition.
    for (const edition of [FBC8, FBC9]) {
      const r = run([...base({ outputAmps: 61 }, 80), disconnect(true, C1)], edition);
      expect(of(r, 'NE4-087'), edition).toEqual([]);
      expect(of(r, 'NE4-090'), edition).toEqual([]);
    }
    // Two managed chargers and a disconnect on one circuit pass at the 9th.
    const managed = [
      ...base({ loadManagement: 'ems' }),
      charger({ id: EV2, at: { x: 150, y: 120 }, loadManagement: 'ems' }),
      disconnect(true, C1),
    ];
    expect(of(run(managed), 'NE4-087')).toEqual([]);
    // A receptacle beside the disconnect still counts.
    expect(of(run([...base({}, 50), disconnect(true, C1), receptacle()]), 'NE4-087')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ others: 1 }) }),
    ]);
  });

  it('a charger alone on its circuit passes at both editions; one on no circuit names the Circuit', () => {
    for (const edition of [FBC8, FBC9]) {
      expect(of(run(base(), edition), 'NE4-087'), edition).toEqual([]);
      expect(of(run(base({ circuit: null }), edition), 'NE4-087'), edition).toEqual([
        expect.objectContaining({ status: 'cannot_check', need: 'Circuit' }),
      ]);
    }
  });
});

describe('AC-EZD-672-2: NE4-088 circuit at 125 percent', () => {
  it('a 48 A charger on a 60 A breaker passes and on 50 A warns; a 40 A charger on 50 A passes', () => {
    expect(of(run(base({ outputAmps: 48 }, 60)), 'NE4-088')).toEqual([]);
    expect(of(run(base({ outputAmps: 48 }, 50)), 'NE4-088')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ breaker: 50, needed: 60 }) }),
    ]);
    expect(of(run(base({ outputAmps: 40 }, 50)), 'NE4-088')).toEqual([]);
  });

  it('with no Output amps it is cannot-check naming Output amps (the EVSE output amperes)', () => {
    expect(of(run(base({ outputAmps: null }, 60)), 'NE4-088')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'cannot_check', need: 'Output amps' }),
    ]);
  });

  it('EZD-620 needs map: NE4-088, NE4-089 and NE4-091 map to the charger’s fields, not to not drawn', () => {
    expect(RULE_NEEDS['NE4-088']).toEqual(['ev_output_amps']);
    expect(RULE_NEEDS['NE4-089']).toEqual(['ev_load_management']);
    expect(RULE_NEEDS['NE4-091']).toEqual(['ev_connection', 'ev_receptacle_rating']);
    for (const id of ['NE4-088', 'NE4-089', 'NE4-091']) expect(RULE_NEEDS[id], id).not.toBe(NOT_DRAWN);
  });
});

describe('AC-EZD-672-3: NE4-090 disconnect and NE4-092 holster height', () => {
  it('a 60 A charger needs no disconnect; 61 A with no lockable disconnect warns, with one serving it passes', () => {
    expect(of(run(base({ outputAmps: 60 }, 80)), 'NE4-090')).toEqual([]);
    expect(of(run(base({ outputAmps: 61 }, 80)), 'NE4-090')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'no_disconnect' }) }),
    ]);
    expect(of(run([...base({ outputAmps: 61 }, 80), disconnect(false)]), 'NE4-090')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'lockable' }) }),
    ]);
    expect(of(run([...base({ outputAmps: 61 }, 80), disconnect(true)]), 'NE4-090')).toEqual([]);
  });

  it('indoors a holster at 18 in. passes and at 17 15/16 in. warns', () => {
    expect(of(run(base({ holsterHeight: 18 })), 'NE4-092')).toEqual([]);
    expect(of(run(base({ holsterHeight: 17 + 15 / 16 })), 'NE4-092')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measured: 17.9375, required: 18 }) }),
    ]);
  });

  it('outdoors 24 in. passes and 23 15/16 in. warns; a Porch or lanai room is outdoors (EZD-670)', () => {
    expect(of(run(base({ at: OUT, holsterHeight: 24 })), 'NE4-092')).toEqual([]);
    expect(of(run(base({ at: OUT, holsterHeight: 23 + 15 / 16 })), 'NE4-092')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measured: 23.9375, required: 24 }) }),
    ]);
    const porch = [garage('porch_lanai'), panel(), circuit(C1, 50), charger({ holsterHeight: 20 })];
    expect(of(run(porch), 'NE4-092')).toEqual([expect.objectContaining({ status: 'fail', values: expect.objectContaining({ required: 24 }) })]);
  });
});

describe('AC-EZD-672-4: GFCI, in-use cover, NE2-061 and the Reminders', () => {
  it('NE4-094: a Receptacle connection with no GFCI warns; with GFCI passes; a hard-wired charger is not held to it', () => {
    expect(of(run(base({ connection: 'receptacle', inUseCover: true })), 'NE4-094')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'gfci' }) }),
    ]);
    expect(of(run(base({ connection: 'receptacle', protection: 'gfci' })), 'NE4-094')).toEqual([]);
    expect(of(run(base({ connection: 'hardwired' })), 'NE4-094')).toEqual([]);
  });

  it('NE4-095: a Receptacle connection outside every room with no In-use cover warns; with one, or indoors, passes', () => {
    const out = (cover: boolean | null) => base({ at: OUT, connection: 'receptacle', protection: 'gfci', inUseCover: cover });
    expect(of(run(out(false)), 'NE4-095')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'in_use_cover' }) }),
    ]);
    expect(of(run(out(true)), 'NE4-095')).toEqual([]);
    expect(of(run(out(null)), 'NE4-095')).toEqual([expect.objectContaining({ status: 'cannot_check', need: 'In-use cover' })]);
    expect(of(run(base({ connection: 'receptacle', inUseCover: false })), 'NE4-095')).toEqual([]);
  });

  it('NE2-061: a New outdoor hard-wired charger on a 40 A circuit with no GFCI warns; on a 60 A circuit it does not', () => {
    expect(of(run(base({ at: OUT }, 40)), 'NE2-061')).toEqual([
      expect.objectContaining({ objectId: EV, status: 'fail', values: expect.objectContaining({ measure: 'gfci' }) }),
    ]);
    expect(of(run(base({ at: OUT }, 60)), 'NE2-061')).toEqual([]);
    expect(of(run([garage(), panel(), circuit(C1, 40, { protection: 'gfci' }), charger({ at: OUT })]), 'NE2-061')).toEqual([]);
    // Indoors it is not an outdoor outlet.
    expect(of(run(base({}, 40)), 'NE2-061')).toEqual([]);
  });

  it('NE4-008 and NE4-093 (indoors) appear with a New charger, and at the 9th so does R3-079 for one in a Garage', () => {
    const r9 = run(base());
    for (const id of ['NE4-008', 'NE4-093', 'NE4-096', 'R3-079'])
      expect(of(r9, id), id).toEqual([expect.objectContaining({ objectId: EV, status: 'reminder' })]);
    const r8 = run(base(), FBC8);
    for (const id of ['NE4-008', 'NE4-093', 'NE4-096'])
      expect(of(r8, id), id).toEqual([expect.objectContaining({ objectId: EV, status: 'reminder' })]);
    expect(of(r8, 'R3-079')).toEqual([]);
  });

  it('a charger on the Garage wall (on the outline, or inside the wall thickness) is in the Garage for R3-079', () => {
    // The Garage outline is the inside wall face, x 0 to 240. On it: x 240. Inside a wall's thickness: 2 in. beyond
    // (within the 3 in. a device reaches a room outline from). 4 in. beyond is in no room.
    for (const x of [240, 242]) {
      const r = run(base({ at: { x, y: 120 } }));
      for (const id of ['R3-079', 'NE4-093'])
        expect(of(r, id), `${id} at x ${x}`).toEqual([expect.objectContaining({ objectId: EV, status: 'reminder' })]);
      expect(of(run(base({ at: { x, y: 120 } }), FBC8), 'R3-079'), `8th at x ${x}`).toEqual([]);
    }
    expect(of(run(base({ at: { x: 244, y: 120 } })), 'R3-079')).toEqual([]);
  });

  it('outdoors NE4-093 and R3-079 do not appear; in a room that is not a Garage R3-079 does not', () => {
    const out = run(base({ at: OUT }));
    expect(of(out, 'NE4-093')).toEqual([]);
    expect(of(out, 'R3-079')).toEqual([]);
    expect(of(out, 'NE4-008')).toHaveLength(1);
    expect(of(run([garage('other'), panel(), circuit(C1, 50), charger()]), 'R3-079')).toEqual([]);
  });
});

describe('EZD-672 NE4-089, NE4-091 and the not-checked line', () => {
  it('NE4-089: an Energy management system or Adjustable setting gives the Checklist item; None gives none', () => {
    for (const lm of ['ems', 'adjustable_setting'] as const)
      expect(of(run(base({ loadManagement: lm })), 'NE4-089'), lm).toEqual([
        expect.objectContaining({ objectId: EV, status: 'reminder' }),
      ]);
    expect(of(run(base({ loadManagement: 'none' })), 'NE4-089')).toEqual([]);
  });

  it('NE4-091: hard-wired passes; a Receptacle connection is cannot-check naming the 625.44 receptacle list', () => {
    expect(of(run(base()), 'NE4-091')).toEqual([]);
    expect(of(run(base({ connection: 'receptacle', protection: 'gfci' })), 'NE4-091')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: '625.44 receptacle list' }),
    ]);
    expect(of(run(base({ connection: null })), 'NE4-091')).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Connection' }),
    ]);
  });

  it('the Check list shows NE4-089 as "Label the adjusted rating durably" and names the 625.44 list for NE4-091', () => {
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    const [item] = of(run(base({ loadManagement: 'ems' })), 'NE4-089');
    expect(checkDetail(t, item!, 'EV charger')).toBe('Label the adjusted rating durably');
    const [list] = of(run(base({ connection: 'receptacle', protection: 'gfci' })), 'NE4-091');
    expect(checkDetail(t, list!, 'EV charger')).toBe('Receptacle not checked against the NEC 625.44 list');
  });

  it('an Existing charger brings none of the EV rules', () => {
    const r = run([garage(), panel(), circuit(C1, 20), charger({ status: 'existing', outputAmps: 61, connection: 'receptacle', holsterHeight: 10 }), receptacle()]);
    for (const id of ['NE4-008', 'NE4-087', 'NE4-088', 'NE4-089', 'NE4-090', 'NE4-091', 'NE4-092', 'NE4-093', 'NE4-094', 'NE4-095', 'NE4-096', 'R3-079'])
      expect(of(r, id, EV), id).toEqual([]);
  });

  it('NE4-087 to NE4-095 and R3-079 leave the Not checked by EZ Draft list at both editions', () => {
    const ids = ['NE4-087', 'NE4-088', 'NE4-089', 'NE4-090', 'NE4-091', 'NE4-092', 'NE4-093', 'NE4-094', 'NE4-095', 'R3-079'];
    for (const edition of [FBC8, FBC9]) {
      const listed = new Set(notCheckedRuleIds(edition));
      expect(ids.filter((id) => listed.has(id)), edition).toEqual([]);
    }
  });
});
