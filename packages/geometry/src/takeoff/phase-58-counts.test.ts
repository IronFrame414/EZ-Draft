// EZD-673 (AC-EZD-673-4; Q-0791, Q-0912; 09i "Cabinets, fixtures, devices | Counts by code or size, by type and by
// device type"; vault/build/assumptions/EZD-673.md Settled wording "Takeoff line labels Microwave, Wall oven, EV
// charger, Disconnect"): the takeoff counts the phase 58 kinds as fixture and device lines, New only, by room, with
// their counts, so none of them is a kind the takeoff does not know (no line). Expected lines are counted by hand from
// the objects written here.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type StoredObject } from '../schema';
import samples from '../schema/samples/v8.json';
import { countTakeoff, TAKEOFF_DEVICE_KINDS, TAKEOFF_FIXTURE_KINDS, type TakeoffCountLine } from './index';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const L = uid(1);
const SETTINGS = { countertopWaste: null, wireSlack: null } as const;

type Raw = { id: string; type: string; schema_version: number; data: Record<string, unknown> };
const SAMPLES = (samples as unknown as { objects: Raw[] }).objects;
// A copy of the v8 sample of `type` and `kind` with its own id, on level L, at `status`, at `geometry`.
function obj(
  n: number,
  type: string,
  kind: string | null,
  geometry: Record<string, unknown>,
  status = 'new',
): Raw {
  const t = SAMPLES.find(
    (o) => o.type === type && (kind === null || (o.data.attributes as { kind?: string }).kind === kind),
  );
  if (t === undefined) throw new Error(`no sample ${type} ${kind ?? ''}`);
  const data = structuredClone(t.data) as Record<string, unknown> & { geometry: Record<string, unknown> };
  return {
    id: uid(n),
    type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...data, level: L, status, geometry: { ...data.geometry, ...geometry } },
  };
}
const room = (n: number, name: string, x0: number, x1: number): Raw => {
  const r = obj(n, 'room', null, {
    boundary: [
      { x: x0, y: 0 },
      { x: x1, y: 0 },
      { x: x1, y: 96 },
      { x: x0, y: 96 },
    ],
  }, 'existing');
  (r.data.attributes as Record<string, unknown>).name = name;
  return r;
};
const parse = (objects: Raw[]): ModelObject[] =>
  objects.map((o) => {
    const r = parseStoredObject(o as unknown as StoredObject);
    if (!r.ok) throw new Error(`${o.type} ${o.id} ${r.issue.issue}`);
    return r.object;
  });
const PHASE_58 = new Set(['microwave', 'wall_oven', 'ev_charger', 'disconnect']);
const ea = (l: TakeoffCountLine) => [l.roomName, l.trade, l.item, l.key, l.unit, l.qty, l.sourceIds];

describe('EZD-673 phase 58 kinds in the takeoff (AC-EZD-673-4)', () => {
  it('the takeoff knows the four kinds', () => {
    expect(TAKEOFF_FIXTURE_KINDS).toEqual(expect.arrayContaining(['microwave', 'wall_oven']));
    expect(TAKEOFF_DEVICE_KINDS).toEqual(expect.arrayContaining(['ev_charger', 'disconnect']));
  });

  it('Microwave, Wall oven, EV charger and Disconnect lines with their counts, New only, by room', () => {
    // Kitchen (0,0)-(240,96): 1 microwave, 2 wall ovens. Garage (300,0)-(600,96): 2 EV chargers, 1 disconnect.
    const objects = parse([
      room(0x10, 'Kitchen', 0, 240),
      room(0x11, 'Garage', 300, 600),
      obj(0x20, 'fixture', 'microwave', { center: { x: 40, y: 30 } }),
      obj(0x21, 'fixture', 'wall_oven', { center: { x: 120, y: 30 } }),
      obj(0x22, 'fixture', 'wall_oven', { center: { x: 180, y: 30 } }),
      obj(0x30, 'device', 'ev_charger', { point: { x: 350, y: 0 } }),
      obj(0x31, 'device', 'ev_charger', { point: { x: 450, y: 0 } }),
      obj(0x32, 'device', 'disconnect', { point: { x: 500, y: 0 } }),
      // Existing and Demo: never counted (EZD-1611b counts New only).
      obj(0x23, 'fixture', 'microwave', { center: { x: 60, y: 30 } }, 'existing'),
      obj(0x33, 'device', 'ev_charger', { point: { x: 550, y: 0 } }, 'demo'),
    ]);
    const lines = countTakeoff(objects, SETTINGS, { scope: 'new' }).filter((l) => PHASE_58.has(l.key));
    expect(lines.map(ea)).toEqual([
      ['Kitchen', 'fixtures', 'fixture', 'microwave', 'EA', 1, [uid(0x20)]],
      ['Kitchen', 'fixtures', 'fixture', 'wall_oven', 'EA', 2, [uid(0x21), uid(0x22)]],
      ['Garage', 'electrical', 'device', 'ev_charger', 'EA', 2, [uid(0x30), uid(0x31)]],
      ['Garage', 'electrical', 'device', 'disconnect', 'EA', 1, [uid(0x32)]],
    ]);
  });
});
