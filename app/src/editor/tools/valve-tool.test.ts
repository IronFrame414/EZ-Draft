// EZD-662 (phase-57 EZD-662 "a point object on the Plumbing layer, with serves (potable, irrigation) for backflow
// devices"; EZD-214 placement status; vault/build/assumptions/EZD-662.md Open row "serves starts Potable"): one click
// places a valve of the chosen kind on the clicked point, with the View's status; it parses back after save.
import { CURRENT_SCHEMA_VERSION, parseStoredObject, VALVE_KINDS } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { placeFixture } from './fixture-tool';
import { F1, idSeq, uid } from './test-utils/fixtures';
import { valveChoice } from './valve-tool';

const ctx = (status: 'existing' | 'new' = 'new') => ({ level: F1, objects: [], newId: idSeq(1), status });
const BACKFLOW: readonly string[] = ['rpz', 'double_check', 'pvb', 'avb'];

describe('EZD-662 Valve tool', () => {
  it('a backflow choice starts serving potable; every other kind serves nothing', () => {
    for (const k of VALVE_KINDS) expect(valveChoice(k).serves, k).toBe(BACKFLOW.includes(k) ? 'potable' : null);
    expect(valveChoice('pvb', 'irrigation').serves).toBe('irrigation');
    expect(valveChoice('mixing', 'irrigation').serves).toBeNull();
  });

  it('a click places each kind on its point with the View status, and it parses back', () => {
    for (const k of VALVE_KINDS) {
      const change = placeFixture(valveChoice(k), { x: 42, y: -18 }, ctx('new'));
      expect(change, k).not.toBeNull();
      expect(change!.id).toBe(uid(1));
      expect(change!.value).toEqual({
        type: 'valve',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: { point: { x: 42, y: -18 } },
          status: 'new',
          level: F1,
          attributes: { kind: k, serves: BACKFLOW.includes(k) ? 'potable' : null },
        },
      });
      expect(
        parseStoredObject({ id: change!.id, type: 'valve', schema_version: CURRENT_SCHEMA_VERSION, data: change!.value!.data }).ok,
      ).toBe(true);
    }
  });

  it('an irrigation PVB placed in the Existing view is Existing and serves irrigation', () => {
    const change = placeFixture(valveChoice('pvb', 'irrigation'), { x: 0, y: 0 }, ctx('existing'));
    expect(change!.value!.data).toMatchObject({ status: 'existing', attributes: { kind: 'pvb', serves: 'irrigation' } });
  });
});
