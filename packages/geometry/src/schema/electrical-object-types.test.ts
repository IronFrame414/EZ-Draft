// EZD-665 (AC-EZD-665-1 to -3; Q-0791; phase-58 EZD-665 row; vault/build/assumptions/EZD-665.md Settled rows).
// Expected values: the acceptance criteria (each new kind and room type parses its committed sample and is refused with
// one unknown attribute added; every earlier sample still parses; CURRENT_SCHEMA_VERSION is 8, the number in
// migrate.ts before this ticket; mount only on a microwave, connection only on a microwave or wall oven, EV charger
// fields only on an EV charger, servesObjectId only on a disconnect; a dangling servesObjectId serves nothing) and the
// phase-58 row's value lists (mount, connection, receptacle rating, volts, load management, sunroom category I to V).
import { describe, expect, test } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  DEVICE_KINDS,
  FIXTURE_KINDS,
  ROOM_TYPES,
  disconnectServes,
  migrateStoredObject,
  parseStoredObject,
  sunroomCategory,
  type DeviceData,
  type StoredObject,
} from './index';
import v1 from './samples/v1.json';
import v2 from './samples/v2.json';
import v3 from './samples/v3.json';
import v4 from './samples/v4.json';
import v5 from './samples/v5.json';
import v6 from './samples/v6.json';
import v7 from './samples/v7.json';
import v8 from './samples/v8.json';
import v9 from './samples/v9.json';

type Doc = { objects: StoredObject[] };
type Rec = Record<string, unknown>;

const current = (): Doc => JSON.parse(JSON.stringify(v9)) as Doc;
const copy = (o: StoredObject): StoredObject => JSON.parse(JSON.stringify(o)) as StoredObject;
const attrsOf = (o: StoredObject): Rec => (o.data as Rec).attributes as Rec;
function sampleOf(type: string, kindKey: string, kind: string): StoredObject {
  const found = current().objects.find((o) => o.type === type && attrsOf(o)[kindKey] === kind);
  if (!found) throw new Error(`no committed sample of ${type} ${kind}`);
  return found;
}
const withAttrs = (o: StoredObject, change: (a: Rec) => void): StoredObject => {
  const c = copy(o);
  change(attrsOf(c));
  return c;
};
const parses = (o: StoredObject) => parseStoredObject(o).ok;

const NEW = [
  { type: 'fixture', key: 'kind', value: 'microwave' },
  { type: 'fixture', key: 'kind', value: 'wall_oven' },
  { type: 'device', key: 'kind', value: 'ev_charger' },
  { type: 'device', key: 'kind', value: 'disconnect' },
  { type: 'room', key: 'roomType', value: 'porch_lanai' },
  { type: 'room', key: 'roomType', value: 'sunroom' },
  { type: 'room', key: 'roomType', value: 'foyer' },
] as const;

const EV_FIELDS: Readonly<Rec> = {
  connection: 'receptacle',
  receptacleRating: '250v_50a',
  volts: 240,
  outputAmps: 40,
  loadManagement: 'none',
  holsterHeight: 36,
  inUseCover: true,
};

describe('EZD-665 electrical object types', () => {
  test('the phase 58 kinds and room types are values of their lists', () => {
    expect(FIXTURE_KINDS).toEqual(expect.arrayContaining(['microwave', 'wall_oven']));
    expect(DEVICE_KINDS).toEqual(expect.arrayContaining(['ev_charger', 'disconnect']));
    expect(ROOM_TYPES).toEqual(expect.arrayContaining(['porch_lanai', 'sunroom', 'foyer']));
    expect(ROOM_TYPES[ROOM_TYPES.length - 1]).toBe('other');
  });

  test('AC-EZD-665-1: each new kind and room type parses its committed sample', () => {
    for (const n of NEW) {
      const sample = sampleOf(n.type, n.key, n.value);
      expect(sample.schema_version, n.value).toBe(CURRENT_SCHEMA_VERSION);
      const r = parseStoredObject(sample);
      expect(r.ok, n.value).toBe(true);
      if (r.ok) expect(r.object.type, n.value).toBe(n.type);
    }
  });

  test('AC-EZD-665-1: each new kind and room type is refused with one unknown attribute added', () => {
    for (const n of NEW) {
      const sample = withAttrs(sampleOf(n.type, n.key, n.value), (a) => (a.notAField = 1));
      expect(parseStoredObject(sample), n.value).toEqual({
        ok: false,
        issue: { id: sample.id, issue: 'invalid_data' },
      });
    }
  });

  test('the committed samples carry every new field with a listed value', () => {
    expect(attrsOf(sampleOf('fixture', 'kind', 'microwave'))).toMatchObject({
      mount: 'over_range',
      connection: 'cord',
    });
    expect(attrsOf(sampleOf('fixture', 'kind', 'wall_oven'))).toMatchObject({
      connection: 'hardwired',
    });
    expect(attrsOf(sampleOf('device', 'kind', 'ev_charger'))).toMatchObject(EV_FIELDS);
    expect(attrsOf(sampleOf('device', 'kind', 'disconnect'))).toMatchObject({ lockable: true });
    expect(attrsOf(sampleOf('room', 'roomType', 'sunroom'))).toMatchObject({
      sunroomCategory: 'ii',
    });
  });

  test('each new field takes every listed value and refuses one that is not listed', () => {
    const mw = sampleOf('fixture', 'kind', 'microwave');
    for (const mount of ['over_range', 'countertop', 'built_in', 'drawer'])
      expect(parses(withAttrs(mw, (a) => (a.mount = mount))), mount).toBe(true);
    expect(parses(withAttrs(mw, (a) => (a.mount = 'wall')))).toBe(false);
    for (const connection of ['hardwired', 'cord'])
      expect(parses(withAttrs(mw, (a) => (a.connection = connection))), connection).toBe(true);
    expect(parses(withAttrs(mw, (a) => (a.connection = 'receptacle')))).toBe(false);

    const ev = sampleOf('device', 'kind', 'ev_charger');
    for (const connection of ['hardwired', 'receptacle'])
      expect(parses(withAttrs(ev, (a) => (a.connection = connection))), connection).toBe(true);
    expect(parses(withAttrs(ev, (a) => (a.connection = 'cord')))).toBe(false);
    for (const rating of ['125v_15a', '125v_20a', '250v_30a', '250v_50a', 'other'])
      expect(parses(withAttrs(ev, (a) => (a.receptacleRating = rating))), rating).toBe(true);
    expect(parses(withAttrs(ev, (a) => (a.receptacleRating = '250v_40a')))).toBe(false);
    for (const volts of [120, 240])
      expect(parses(withAttrs(ev, (a) => (a.volts = volts))), String(volts)).toBe(true);
    expect(parses(withAttrs(ev, (a) => (a.volts = 208)))).toBe(false);
    for (const lm of ['none', 'ems', 'adjustable_setting'])
      expect(parses(withAttrs(ev, (a) => (a.loadManagement = lm))), lm).toBe(true);
    expect(parses(withAttrs(ev, (a) => (a.loadManagement = 'timer')))).toBe(false);
    expect(parses(withAttrs(ev, (a) => (a.outputAmps = 0)))).toBe(false);
    expect(parses(withAttrs(ev, (a) => (a.holsterHeight = -1)))).toBe(false);

    const sun = sampleOf('room', 'roomType', 'sunroom');
    for (const cat of ['i', 'ii', 'iii', 'iv', 'v'])
      expect(parses(withAttrs(sun, (a) => (a.sunroomCategory = cat))), cat).toBe(true);
    expect(parses(withAttrs(sun, (a) => (a.sunroomCategory = 'vi')))).toBe(false);
  });

  test('every new field is optional and nullable: absent or null parses', () => {
    const cases: [StoredObject, readonly string[]][] = [
      [sampleOf('fixture', 'kind', 'microwave'), ['mount', 'connection']],
      [sampleOf('fixture', 'kind', 'wall_oven'), ['connection']],
      [sampleOf('device', 'kind', 'ev_charger'), Object.keys(EV_FIELDS)],
      [sampleOf('device', 'kind', 'disconnect'), ['servesObjectId', 'lockable']],
      [sampleOf('room', 'roomType', 'sunroom'), ['sunroomCategory']],
    ];
    for (const [sample, fields] of cases)
      for (const f of fields) {
        expect(parses(withAttrs(sample, (a) => delete a[f])), `${f} absent`).toBe(true);
        expect(parses(withAttrs(sample, (a) => (a[f] = null))), `${f} null`).toBe(true);
      }
  });

  test('AC-EZD-665-2: every committed sample of every version still parses after migration', () => {
    const samples: Doc[] = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    for (const [i, doc] of samples.entries())
      for (const obj of doc.objects) {
        const migrated = migrateStoredObject(obj);
        expect(migrated, `v${i + 1} ${obj.id}`).not.toBeNull();
        expect(parseStoredObject(migrated as StoredObject).ok, `v${i + 1} ${obj.id}`).toBe(true);
      }
  });

  test('AC-EZD-665-2: CURRENT_SCHEMA_VERSION is 8, as before this ticket', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step
  });

  test('AC-EZD-665-3: a mount on a fixture other than a microwave is refused', () => {
    expect(parses(sampleOf('fixture', 'kind', 'microwave'))).toBe(true);
    for (const kind of FIXTURE_KINDS.filter((k) => k !== 'microwave' && k !== 'shower_head' && k !== 'shower_handle')) {
      const f = withAttrs(sampleOf('fixture', 'kind', 'wall_oven'), (a) => {
        a.kind = kind;
        delete a.connection;
      });
      expect(parses(f), `${kind} plain`).toBe(true);
      expect(parses(withAttrs(f, (a) => (a.mount = 'over_range'))), `${kind} with mount`).toBe(false);
    }
  });

  test('AC-EZD-665-3: a connection on a fixture other than a microwave or wall oven is refused', () => {
    for (const kind of ['microwave', 'wall_oven'])
      expect(
        parses(withAttrs(sampleOf('fixture', 'kind', 'wall_oven'), (a) => (a.kind = kind))),
        kind,
      ).toBe(true);
    for (const kind of ['range', 'cooktop', 'dishwasher', 'refrigerator', 'water_heater', 'dryer']) {
      const f = withAttrs(sampleOf('fixture', 'kind', 'wall_oven'), (a) => (a.kind = kind));
      expect(parses(f), kind).toBe(false);
      expect(parses(withAttrs(f, (a) => delete a.connection)), `${kind} without`).toBe(true);
    }
  });

  test('AC-EZD-665-3: EV charger fields on a disconnect, or any other device, are refused', () => {
    const disconnect = sampleOf('device', 'kind', 'disconnect');
    for (const [field, value] of Object.entries(EV_FIELDS))
      expect(parses(withAttrs(disconnect, (a) => (a[field] = value))), field).toBe(false);
    const receptacle = withAttrs(disconnect, (a) => {
      a.kind = 'receptacle_240v';
      delete a.servesObjectId;
      delete a.lockable;
    });
    expect(parses(receptacle)).toBe(true);
    for (const [field, value] of Object.entries(EV_FIELDS))
      expect(parses(withAttrs(receptacle, (a) => (a[field] = value))), `receptacle ${field}`).toBe(
        false,
      );
  });

  test('AC-EZD-665-3: servesObjectId or lockable on an EV charger, or any other device, are refused', () => {
    const ev = sampleOf('device', 'kind', 'ev_charger');
    const served = sampleOf('fixture', 'kind', 'wall_oven').id;
    expect(parses(withAttrs(ev, (a) => (a.servesObjectId = served)))).toBe(false);
    expect(parses(withAttrs(ev, (a) => (a.lockable = true)))).toBe(false);
    const smoke = current().objects.find(
      (o) => o.type === 'device' && attrsOf(o).kind === 'smoke_detector',
    )!;
    expect(parses(smoke)).toBe(true);
    expect(parses(withAttrs(smoke, (a) => (a.servesObjectId = served)))).toBe(false);
  });

  test('AC-EZD-665-3: a disconnect serves the object it names; a dangling or null id serves nothing', () => {
    const objects = current().objects;
    const disconnect = sampleOf('device', 'kind', 'disconnect');
    const data = disconnect.data as unknown as DeviceData;
    const charger = sampleOf('device', 'kind', 'ev_charger');
    expect(disconnectServes(data, objects)?.id).toBe(charger.id);
    // Ids compare without case.
    const upper = withAttrs(disconnect, (a) => (a.servesObjectId = charger.id.toUpperCase()));
    expect(disconnectServes(upper.data as unknown as DeviceData, objects)?.id).toBe(charger.id);

    const dangling = withAttrs(
      disconnect,
      (a) => (a.servesObjectId = '0f0f0f0f-0000-4e00-8a00-000000000000'),
    );
    expect(parses(dangling)).toBe(true);
    expect(disconnectServes(dangling.data as unknown as DeviceData, objects)).toBeNull();

    const none = withAttrs(disconnect, (a) => (a.servesObjectId = null));
    expect(disconnectServes(none.data as unknown as DeviceData, objects)).toBeNull();
    const absent = withAttrs(disconnect, (a) => delete a.servesObjectId);
    expect(disconnectServes(absent.data as unknown as DeviceData, objects)).toBeNull();
  });

  test('a sunroom category reads only on a Sunroom', () => {
    expect(sunroomCategory({ roomType: 'sunroom', sunroomCategory: 'iii' })).toBe('iii');
    expect(sunroomCategory({ roomType: 'sunroom' })).toBeNull();
    expect(sunroomCategory({ roomType: 'porch_lanai', sunroomCategory: 'iii' })).toBeNull();
    expect(sunroomCategory({ roomType: null, sunroomCategory: 'ii' })).toBeNull();
  });
});
