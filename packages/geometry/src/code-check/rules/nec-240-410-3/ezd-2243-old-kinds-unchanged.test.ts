// EZD-2243 AC-EZD-2243-3: no rule stops reporting something it reports today. The rules' receptacle sets changed
// only by the two new kinds (receptacle_dedicated, receptacle_floor); every receptacle of the old kinds (duplex,
// 240 V, GFCI) is read by each shared predicate exactly as before, so a model of only the old kinds gives the same
// results (vault/build/assumptions/EZD-2243.md, AC-EZD-2243-3 row). The old values are the pre-EZD-2243 code:
// RECEPTACLE_KINDS = duplex, 240 V, GFCI; a 240 V receptacle was the receptacle_240v kind only; with no rating typed
// only a duplex read as 15 or 20 A. Each rule's own existing tests, unedited, keep its duplex results.
import { describe, expect, it } from 'vitest';
import type { ModelDocument, ModelObject } from '../../../schema';
import {
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  RECEPTACLE_KINDS,
  is240Receptacle,
  isReceptacle,
  receptacleWithout,
  untypedIs15or20,
  type Device,
} from './nec';
import { circuit, dev, uid } from './ezd-2243-builders';

const OLD_KINDS = ['receptacle_duplex', 'receptacle_240v', 'receptacle_gfci'] as const;
const C1 = uid(2);
const C2 = uid(3);
const model = (...objects: ModelObject[]) => ({ objects }) as unknown as ModelDocument;
const on = (kind: string, c: string | undefined) => dev(uid(30), kind, { x: 0, y: 0 }, c ? { circuit: c } : {}) as Device;
const MODEL = model(circuit(C1), circuit(C2, { poles: 2, breaker: 30 }));

describe('EZD-2243 AC-EZD-2243-3: the old receptacle kinds are read as before', () => {
  it('every old kind is still a receptacle; the only kinds added are the dedicated and floor receptacles', () => {
    for (const k of OLD_KINDS) expect(RECEPTACLE_KINDS.has(k), k).toBe(true);
    expect([...RECEPTACLE_KINDS].filter((k) => !(OLD_KINDS as readonly string[]).includes(k)).sort()).toEqual(
      [DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE].sort(),
    );
  });

  it('a rule that leaves a new kind out by name still reads every old kind, and the set without both is the old set', () => {
    const sets = [
      receptacleWithout(DEDICATED_RECEPTACLE),
      receptacleWithout(FLOOR_RECEPTACLE),
      receptacleWithout(DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE),
    ];
    for (const k of OLD_KINDS) {
      expect(isReceptacle(on(k, C1)), k).toBe(true);
      for (const s of sets) expect(s(on(k, C1)), k).toBe(true);
    }
    const both = receptacleWithout(DEDICATED_RECEPTACLE, FLOOR_RECEPTACLE);
    expect(both(on(DEDICATED_RECEPTACLE, C1))).toBe(false);
    expect(both(on(FLOOR_RECEPTACLE, C1))).toBe(false);
  });

  it('a 240 V receptacle is still the 240 V kind alone among the old kinds, on any circuit', () => {
    for (const c of [undefined, C1, C2]) {
      expect(is240Receptacle(MODEL, on('receptacle_240v', c))).toBe(true);
      expect(is240Receptacle(MODEL, on('receptacle_duplex', c))).toBe(false);
      expect(is240Receptacle(MODEL, on('receptacle_gfci', c))).toBe(false);
    }
  });

  it('with no rating typed, a duplex still reads as 15 or 20 A and a 240 V or GFCI receptacle does not', () => {
    for (const c of [undefined, C1, C2]) {
      expect(untypedIs15or20(MODEL, on('receptacle_duplex', c))).toBe(true);
      expect(untypedIs15or20(MODEL, on('receptacle_240v', c))).toBe(false);
      expect(untypedIs15or20(MODEL, on('receptacle_gfci', c))).toBe(false);
    }
  });
});
