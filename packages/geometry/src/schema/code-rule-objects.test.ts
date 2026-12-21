// EZD-644 (AC-EZD-644-1 to -4; Q-0789; vault/build/assumptions/EZD-644.md Settled rows). Expected values: the
// acceptance criteria (each new type parses its sample and refuses it with a required field removed or an unknown
// attribute added; CURRENT_SCHEMA_VERSION is 7, the number in migrate.ts before this ticket; a garage door has swing
// and hand null; fileRefs gives no file ids), the phase-57 EZD-644 row (the new kinds, room types and material) and
// the Settled row "hvac fuel values" (a gas kind takes only natural_gas or lp; a generator natural_gas, lp or diesel).
import { describe, expect, test } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  FILE_REFS_TYPES,
  OBJECT_TYPES,
  fileRefs,
  parseModelDocument,
  parseStoredObject,
  type StoredObject,
} from './index';
import v1 from './samples/v1.json';
import v2 from './samples/v2.json';
import v3 from './samples/v3.json';
import v4 from './samples/v4.json';
import v5 from './samples/v5.json';
import v6 from './samples/v6.json';
import v7 from './samples/v7.json';

type Doc = { objects: StoredObject[] };
type Rec = Record<string, unknown>;

const NEW_TYPES = [
  'stair',
  'guard',
  'ramp',
  'loft',
  'skylight',
  'fireplace',
  'pool',
  'valve',
] as const;
const NEW_HVAC_KINDS = [
  'gas_furnace',
  'oil_furnace',
  'boiler',
  'gas_wall_furnace',
  'oil_wall_furnace',
  'unvented_gas_heater',
  'gas_unit_heater',
  'infrared_heater',
  'solid_fuel_stove',
  'fireplace_stove',
  'sauna_heater',
  'generator',
] as const;

const current = (): Doc => JSON.parse(JSON.stringify(v7)) as Doc;
const copy = (o: StoredObject): StoredObject => JSON.parse(JSON.stringify(o)) as StoredObject;
const attrsOf = (o: StoredObject): Rec => (o.data as Rec).attributes as Rec;
const geometryOf = (o: StoredObject): Rec => (o.data as Rec).geometry as Rec;
const kindOf = (o: StoredObject): unknown => attrsOf(o).kind;
function sampleOf(type: string, where: (o: StoredObject) => boolean = () => true): StoredObject {
  const found = current().objects.find((o) => o.type === type && where(o));
  if (!found) throw new Error(`no committed sample of ${type}`);
  return found;
}
const refused = (o: StoredObject) => ({ ok: false, issue: { id: o.id, issue: 'invalid_data' } });

describe('EZD-644 code-rule object types', () => {
  test('AC-EZD-644-1: each new type parses its committed sample', () => {
    for (const type of NEW_TYPES) {
      const sample = sampleOf(type);
      expect(sample.schema_version, type).toBe(7);
      const r = parseStoredObject(sample);
      expect(r.ok, type).toBe(true);
      if (r.ok) expect(r.object.type, type).toBe(type);
    }
  });

  test('AC-EZD-644-1: each new type refuses its sample with any one required field removed', () => {
    for (const type of NEW_TYPES) {
      const sample = sampleOf(type);
      const attributes = Object.keys(attrsOf(sample));
      const geometry = Object.keys(geometryOf(sample));
      expect(attributes.length, type).toBeGreaterThan(0);
      expect(geometry.length, type).toBeGreaterThan(0);
      for (const key of attributes) {
        const o = copy(sample);
        delete attrsOf(o)[key];
        expect(parseStoredObject(o), `${type} without attributes.${key}`).toEqual(refused(o));
      }
      for (const key of geometry) {
        const o = copy(sample);
        delete geometryOf(o)[key];
        expect(parseStoredObject(o), `${type} without geometry.${key}`).toEqual(refused(o));
      }
      for (const key of ['geometry', 'status', 'level', 'attributes']) {
        const o = copy(sample);
        delete (o.data as Rec)[key];
        expect(parseStoredObject(o), `${type} without ${key}`).toEqual(refused(o));
      }
    }
  });

  test('AC-EZD-644-1: each new type refuses its sample with one unknown attribute added', () => {
    for (const type of NEW_TYPES) {
      const inAttributes = copy(sampleOf(type));
      attrsOf(inAttributes).notAField = 1;
      expect(parseStoredObject(inAttributes), `${type} attributes`).toEqual(refused(inAttributes));
      const inGeometry = copy(sampleOf(type));
      geometryOf(inGeometry).notAField = 1;
      expect(parseStoredObject(inGeometry), `${type} geometry`).toEqual(refused(inGeometry));
      const onData = copy(sampleOf(type));
      (onData.data as Rec).notAField = 1;
      expect(parseStoredObject(onData), `${type} data`).toEqual(refused(onData));
    }
  });

  test('AC-EZD-644-2: every committed sample of every version still parses and the version is still 7', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step
    const samples = [v1, v2, v3, v4, v5, v6, v7] as unknown as Doc[];
    samples.forEach((doc, i) => {
      expect(doc.objects.length).toBeGreaterThan(0);
      for (const o of doc.objects) {
        expect(o.schema_version).toBe(i + 1);
        expect(parseStoredObject(o).ok, `v${i + 1} ${o.type} ${o.id}`).toBe(true);
      }
      expect(parseModelDocument(doc).ok, `v${i + 1} document`).toBe(true);
    });
    // Every type has a sample at the current version, so "every earlier type" is every type.
    // EZD-3011: but room_line, new at version 9; its sample is in v9.json (room-line.test.ts).
    const sampled = new Set((v7 as unknown as Doc).objects.map((o) => o.type));
    for (const type of OBJECT_TYPES.filter((t) => t !== 'room_line'))
      expect(sampled.has(type), type).toBe(true);
  });

  test('AC-EZD-644-3: a garage door parses with swing and hand null and is refused with a swing', () => {
    const door = sampleOf('opening', (o) => kindOf(o) === 'garage_door');
    expect(attrsOf(door).swing).toBeNull();
    expect(attrsOf(door).hand).toBeNull();
    expect(parseStoredObject(door).ok).toBe(true);
    const swung = copy(door);
    attrsOf(swung).swing = 'left';
    expect(parseStoredObject(swung)).toEqual(refused(swung));
    const handed = copy(door);
    attrsOf(handed).hand = 'left';
    expect(parseStoredObject(handed)).toEqual(refused(handed));
    // Its code data is optional: without it the garage door still parses.
    const bare = copy(door);
    for (const key of ['glazed', 'designPressure', 'productApproval', 'opener'])
      delete attrsOf(bare)[key];
    expect(parseStoredObject(bare).ok).toBe(true);
  });

  test('AC-EZD-644-3: a floor drain, each new hvac kind, carport and sauna rooms and a glass block wall layer parse', () => {
    const drain = sampleOf('fixture', (o) => kindOf(o) === 'floor_drain');
    expect(parseStoredObject(drain).ok).toBe(true);
    for (const kind of NEW_HVAC_KINDS) {
      const hvac = sampleOf('hvac', (o) => kindOf(o) === kind);
      expect(parseStoredObject(hvac).ok, kind).toBe(true);
      // The code data is optional: the bare kind parses too.
      const bare = copy(hvac);
      (bare.data as Rec).attributes = { kind, width: 22, depth: 30 };
      expect(parseStoredObject(bare).ok, `${kind} bare`).toBe(true);
    }
    for (const roomType of ['carport', 'sauna']) {
      const room = sampleOf('room', (o) => attrsOf(o).roomType === roomType);
      expect(parseStoredObject(room).ok, roomType).toBe(true);
    }
    const wall = sampleOf('wall', (o) =>
      (attrsOf(o).layers as { material: string }[]).some((l) => l.material === 'glass_block'),
    );
    expect(parseStoredObject(wall).ok).toBe(true);
    const noUnit = copy(wall);
    delete attrsOf(noUnit).glassBlockUnit;
    expect(parseStoredObject(noUnit).ok).toBe(true);
  });

  test('AC-EZD-644-3: a glass block window infill parses on an opening and an unknown infill is refused', () => {
    const window = copy(sampleOf('opening', (o) => kindOf(o) === 'window'));
    attrsOf(window).infill = 'glass_block';
    attrsOf(window).glassBlockUnit = { unitType: 'thin', thickness: 3.125 };
    expect(parseStoredObject(window).ok).toBe(true);
    attrsOf(window).infill = 'brick';
    expect(parseStoredObject(window)).toEqual(refused(window));
  });

  test('hvac fuel: a gas kind takes only natural gas or LP; a generator natural gas, LP or diesel', () => {
    const cases: [string, string, boolean][] = [
      ['gas_furnace', 'natural_gas', true],
      ['gas_furnace', 'lp', true],
      ['gas_furnace', 'oil', false],
      ['gas_wall_furnace', 'wood', false],
      ['unvented_gas_heater', 'electric', false],
      ['gas_unit_heater', 'diesel', false],
      ['sauna_heater', 'electric', true],
      ['sauna_heater', 'natural_gas', true],
      ['sauna_heater', 'wood', false],
      ['solid_fuel_stove', 'wood', true],
      ['solid_fuel_stove', 'pellet', true],
      ['solid_fuel_stove', 'lp', false],
      ['generator', 'diesel', true],
      ['generator', 'natural_gas', true],
      ['generator', 'electric', false],
      ['gas_furnace', 'coal', false],
    ];
    for (const [kind, fuel, ok] of cases) {
      const o = copy(sampleOf('hvac', (x) => kindOf(x) === kind));
      attrsOf(o).fuel = fuel;
      expect(parseStoredObject(o).ok, `${kind} ${fuel}`).toBe(ok);
    }
  });

  test('valve: a backflow kind names what it serves and no other kind does', () => {
    const rpz = sampleOf('valve');
    expect(attrsOf(rpz)).toEqual({ kind: 'rpz', serves: 'irrigation' });
    const noServes = copy(rpz);
    attrsOf(noServes).serves = null;
    expect(parseStoredObject(noServes)).toEqual(refused(noServes));
    const mixing = copy(rpz);
    attrsOf(mixing).kind = 'mixing';
    expect(parseStoredObject(mixing)).toEqual(refused(mixing));
    attrsOf(mixing).serves = null;
    expect(parseStoredObject(mixing).ok).toBe(true);
  });

  test('AC-EZD-644-4: fileRefs returns no file ids for each new type', () => {
    for (const type of NEW_TYPES) {
      const r = parseStoredObject(sampleOf(type));
      expect(r.ok, type).toBe(true);
      if (r.ok) expect(fileRefs(r.object), type).toEqual([]);
    }
  });

  test('AC-EZD-644-4: the FILE_REFS map covers every type in OBJECT_TYPES', () => {
    expect([...FILE_REFS_TYPES].sort()).toEqual([...OBJECT_TYPES].sort());
    for (const type of NEW_TYPES) expect(OBJECT_TYPES).toContain(type);
  });
});
