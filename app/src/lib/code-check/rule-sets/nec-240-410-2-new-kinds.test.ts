// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the box
// rules of NEC Art. 240-410 (2 of 4). Expected results come from the catalog's check text
// (vault/spec/code-rules.json): NE3-081 "Receptacles in a floor require a box listed specifically for floor use";
// NE3-064 the outlet box Reminder; NE3-067 box fill (the Settled row 1 allowances of EZD-635: 2.25 cu in. per 12 AWG
// allowance); NE3-074 the box setback in a wall finish (1/4 in. in noncombustible finish). Never from running the code.
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { slot } from './nec-240-410-2';

const FBC9 = 'fbc9_nec2023';
const registry = createRuleRegistry(slot.ruleSets(CODE_EDITIONS));
type Values = Record<string, unknown>;
const run = (objects: ModelObject[]): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition: FBC9, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const rect = (w: number, d: number): Point[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];
const DEV = uid(600);
const C1 = uid(500);
// A 10 x 10 ft room's walls, wall 1 along y = 0.
const walls = () => chain(1, rect(120, 120), 'right', F1).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject);
const device = (kind: string, point: Point, o: { code?: Values; circuit?: string; host?: Values } = {}): ModelObject =>
  ({
    id: DEV,
    type: 'device',
    data: {
      geometry: o.host ? { host: o.host, point } : { point },
      status: 'new',
      level: F1,
      attributes: { kind, circuit: o.circuit ?? null },
      ...(o.code ? { code: o.code } : {}),
    },
  }) as unknown as ModelObject;
const circuit = (): ModelObject =>
  ({
    id: C1,
    type: 'circuit',
    data: {
      status: 'existing',
      level: F1,
      attributes: { panel: uid(400), space: 1, poles: 1, name: 'C', breaker: 20, protection: null, dedicated: true, load: 0, wire: '12' },
    },
  }) as unknown as ModelObject;

describe('EZD-2243 NEC 240-410 (2 of 4): dedicated and floor receptacles in their boxes', () => {
  it('NE3-081: a floor receptacle needs a listed floor box, also where its point lies on a wall line; a dedicated one on a wall does not', () => {
    expect(of(run([...walls(), device('receptacle_floor', { x: 60, y: 60 })]), 'NE3-081')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DEV }),
    ]);
    expect(of(run([...walls(), device('receptacle_floor', { x: 60, y: 0 })]), 'NE3-081')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: DEV }),
    ]);
    expect(of(run([...walls(), device('receptacle_dedicated', { x: 60, y: 0 })]), 'NE3-081')).toEqual([]);
  });

  it('NE3-064: the outlet box Reminder appears on a New dedicated or floor receptacle', () => {
    for (const kind of ['receptacle_dedicated', 'receptacle_floor']) {
      expect(of(run([...walls(), device(kind, { x: 60, y: 0 })]), 'NE3-064'), kind).toEqual([
        expect.objectContaining({ status: 'reminder', objectId: DEV }),
      ]);
    }
  });

  it('NE3-067: an 18.0 cu in. box holding a dedicated or floor receptacle with 20.25 cu in. of 12 AWG allowances warns', () => {
    // Six conductors, one device, no clamps, three grounds = 6 + 2 + 0 + 1 = 9 allowances of 2.25 = 20.25 cu in.
    const fill = { box_material: 'nonmetallic', box_volume: 18, box_conductors: 6, box_devices: 1, box_clamps: false, box_grounds: 3 };
    for (const kind of ['receptacle_dedicated', 'receptacle_floor']) {
      const r = of(run([...walls(), circuit(), device(kind, { x: 60, y: 0 }, { code: fill, circuit: C1 })]), 'NE3-067');
      expect(r, kind).toEqual([expect.objectContaining({ status: 'fail', objectId: DEV, values: { volume: 18, fill: 20.25 } })]);
    }
  });

  it('NE3-074: 1/2 in. of tile over a dedicated receptacle\'s wall box warns (1/4 in. most); a floor receptacle is in a floor box, not read', () => {
    const code = { finish_at_device: 'noncombustible', added_finish_thickness: 0.5 };
    expect(of(run([...walls(), device('receptacle_dedicated', { x: 60, y: 0 }, { code })]), 'NE3-074')[0]).toMatchObject({
      status: 'fail',
      values: { measured: 0.5, required: 0.25 },
    });
    expect(of(run([...walls(), device('receptacle_floor', { x: 60, y: 60 }, { code })]), 'NE3-074')).toEqual([]);
  });
});
