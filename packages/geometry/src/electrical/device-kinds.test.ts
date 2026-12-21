// EZD-3009 (AC-EZD-3009-1 to -4; 2.5D build spec "Model data > Device and fixture"; audit decision "Devices (reversal
// 3)"). Expected values come from the acceptance criteria and the ticket record: each of the six new kinds parses its
// committed sample (samples/v9.json) on a host its kind allows and is refused with one unknown attribute added;
// lighting for recessed_light, ceiling_fan, wall_sconce and pendant, plumbing for ice_maker_box, electrical for every
// receptacle and switch kind; receptacle_floor takes the floor only, recessed_light, ceiling_fan and pendant the
// ceiling only, wall_sconce, switches and wall receptacles a wall or run side; a receptacle_gfci with no protection
// field reads as GFCI protected through the code check's gfciProtected, as a duplex with protection 'gfci' does; every
// earlier sample still parses and CURRENT_SCHEMA_VERSION is 9, the number in migrate.ts before this ticket.
import { describe, expect, test } from 'vitest';
import { gfciProtected } from '../code-check/rules/nec-240-410-3/nec';
import {
  CURRENT_SCHEMA_VERSION,
  DEVICE_KINDS,
  parseStoredObject,
  type DeviceKind,
  type ModelDocument,
  type ModelObject,
  type StoredObject,
} from '../schema';
import v1 from '../schema/samples/v1.json';
import v2 from '../schema/samples/v2.json';
import v3 from '../schema/samples/v3.json';
import v4 from '../schema/samples/v4.json';
import v5 from '../schema/samples/v5.json';
import v6 from '../schema/samples/v6.json';
import v7 from '../schema/samples/v7.json';
import v8 from '../schema/samples/v8.json';
import v9 from '../schema/samples/v9.json';
import { deviceDiscipline, deviceHasGfci, deviceHostAllowed, deviceHostKinds } from './device-kinds';
import * as electrical from './index';

type Doc = { objects: StoredObject[] };
type Rec = Record<string, unknown>;

const NEW_KINDS = [
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_floor',
  'wall_sconce',
  'pendant',
  'ice_maker_box',
] as const;

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const attrsOf = (o: StoredObject): Rec => (o.data as Rec).attributes as Rec;
const hostOf = (o: StoredObject): Rec | undefined => ((o.data as Rec).geometry as Rec).host as Rec | undefined;
function sampleOf(kind: string): StoredObject {
  const found = (v9 as unknown as Doc).objects.find((o) => o.type === 'device' && attrsOf(o).kind === kind);
  if (!found) throw new Error(`no committed sample of device ${kind}`);
  return copy(found);
}
function parsed(o: StoredObject): ModelObject {
  const r = parseStoredObject(o);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.issue)}`);
  return r.object;
}

describe('EZD-3009 new device kinds parse', () => {
  test('AC-EZD-3009-1: the six kinds are device kinds', () => {
    for (const k of NEW_KINDS) expect(DEVICE_KINDS as readonly string[], k).toContain(k);
  });

  test('AC-EZD-3009-1: each new kind parses its committed sample on a host its kind allows', () => {
    for (const kind of NEW_KINDS) {
      const sample = sampleOf(kind);
      expect(sample.schema_version, kind).toBe(CURRENT_SCHEMA_VERSION);
      const host = hostOf(sample);
      expect(host, kind).toBeDefined();
      expect(deviceHostKinds(kind), kind).toContain(host!.kind);
      const r = parseStoredObject(sample);
      expect(r.ok, kind).toBe(true);
      if (r.ok) expect(r.object.type, kind).toBe('device');
    }
  });

  test('AC-EZD-3009-1: each new kind is refused with one unknown attribute added', () => {
    for (const kind of NEW_KINDS) {
      const sample = sampleOf(kind);
      attrsOf(sample).notAField = 1;
      expect(parseStoredObject(sample), kind).toEqual({
        ok: false,
        issue: { id: sample.id, issue: 'invalid_data' },
      });
    }
  });
});

describe('EZD-3009 discipline and hosts', () => {
  test('AC-EZD-3009-2: lights and fans are lighting, the ice maker box plumbing, receptacles and switches electrical', () => {
    for (const k of ['recessed_light', 'ceiling_fan', 'wall_sconce', 'pendant'] as const)
      expect(deviceDiscipline(k), k).toBe('lighting');
    expect(deviceDiscipline('ice_maker_box')).toBe('plumbing');
    const electrical = DEVICE_KINDS.filter((k) => k.startsWith('receptacle_') || k.startsWith('switch_'));
    expect(electrical).toEqual([
      'receptacle_duplex',
      'receptacle_240v',
      'switch_single',
      'switch_3way',
      'switch_dimmer',
      'receptacle_gfci',
      'receptacle_dedicated',
      'receptacle_floor',
    ]);
    for (const k of electrical) expect(deviceDiscipline(k), k).toBe('electrical');
  });

  test('AC-EZD-3009-2: receptacle_floor refuses a wall host, wall_sconce refuses a floor host', () => {
    expect(deviceHostAllowed('receptacle_floor', 'wall')).toBe(false);
    expect(deviceHostAllowed('wall_sconce', 'floor')).toBe(false);
    expect(deviceHostKinds('receptacle_floor')).toEqual(['floor']);
  });

  test('AC-EZD-3009-2: ceiling-only lights, wall or run-side sconce, switches and wall receptacles', () => {
    for (const k of ['recessed_light', 'ceiling_fan', 'pendant'] as const)
      expect(deviceHostKinds(k), k).toEqual(['ceiling']);
    const wallOrRun: DeviceKind[] = [
      'wall_sconce',
      'switch_single',
      'switch_3way',
      'switch_dimmer',
      'receptacle_duplex',
      'receptacle_240v',
      'receptacle_gfci',
      'receptacle_dedicated',
    ];
    for (const k of wallOrRun) {
      expect([...deviceHostKinds(k)].sort(), k).toEqual(['run_side', 'wall']);
      expect(deviceHostAllowed(k, 'floor'), k).toBe(false);
      expect(deviceHostAllowed(k, 'ceiling'), k).toBe(false);
    }
  });

  test('AC-EZD-3009-2: every kind has at least one host and a discipline, and the lookups are on @ezdraft/geometry/electrical', () => {
    for (const k of DEVICE_KINDS) {
      expect(deviceHostKinds(k).length, k).toBeGreaterThan(0);
      expect(['electrical', 'lighting', 'plumbing'], k).toContain(deviceDiscipline(k));
    }
    expect(electrical.deviceDiscipline).toBe(deviceDiscipline);
    expect(electrical.deviceHostKinds).toBe(deviceHostKinds);
    expect(electrical.deviceHasGfci).toBe(deviceHasGfci);
  });
});

describe('EZD-3009 GFCI receptacle reads as protected', () => {
  test('AC-EZD-3009-3: a receptacle_gfci with no protection field is GFCI protected, as a duplex with protection gfci', () => {
    const gfci = sampleOf('receptacle_gfci');
    expect(attrsOf(gfci)).not.toHaveProperty('protection');
    expect(attrsOf(gfci)).not.toHaveProperty('circuit');
    const duplex = copy(gfci);
    duplex.id = '6a3009e0-00a1-4e00-8a00-0000000000a1';
    attrsOf(duplex).kind = 'receptacle_duplex';
    attrsOf(duplex).protection = 'gfci';
    const plain = copy(gfci);
    plain.id = '6a3009e0-00a2-4e00-8a00-0000000000a2';
    attrsOf(plain).kind = 'receptacle_duplex';

    const objects = [parsed(gfci), parsed(duplex), parsed(plain)];
    const model: ModelDocument = { objects };
    const asDevice = (o: ModelObject) => o as Parameters<typeof gfciProtected>[1];
    expect(gfciProtected(model, asDevice(objects[1]!))).toBe(true);
    expect(gfciProtected(model, asDevice(objects[0]!))).toBe(true);
    // A duplex with no protection and no circuit is not.
    expect(gfciProtected(model, asDevice(objects[2]!))).toBe(false);
  });

  test('AC-EZD-3009-3: deviceHasGfci reads the kind and the protection field', () => {
    expect(deviceHasGfci({ kind: 'receptacle_gfci' })).toBe(true);
    expect(deviceHasGfci({ kind: 'receptacle_gfci', protection: null })).toBe(true);
    expect(deviceHasGfci({ kind: 'receptacle_duplex', protection: 'gfci' })).toBe(true);
    expect(deviceHasGfci({ kind: 'receptacle_duplex', protection: 'dual' })).toBe(true);
    expect(deviceHasGfci({ kind: 'receptacle_duplex', protection: 'afci' })).toBe(false);
    expect(deviceHasGfci({ kind: 'receptacle_duplex' })).toBe(false);
    expect(deviceHasGfci({ kind: 'receptacle_dedicated' })).toBe(false);
  });
});

describe('EZD-3009 schema version', () => {
  test('AC-EZD-3009-4: every committed sample of every version still parses', () => {
    const samples = [v1, v2, v3, v4, v5, v6, v7, v8, v9] as unknown as Doc[];
    for (const [i, doc] of samples.entries())
      for (const obj of doc.objects) expect(parseStoredObject(obj).ok, `v${i + 1} ${obj.id}`).toBe(true);
  });

  test('AC-EZD-3009-4: CURRENT_SCHEMA_VERSION is 9, as before this ticket', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
