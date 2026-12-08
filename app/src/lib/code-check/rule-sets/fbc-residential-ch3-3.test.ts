// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-616 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/fbc-residential-ch3-3';
import { slot } from './fbc-residential-ch3-3';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-616 rule set slot', () => {
  it('is EZD-616\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-616');
    expect(NOT_CHECKED.ticket).toBe('EZD-616');
  });

  it('gives sets only for the editions asked, each rule under its set\'s code and each rule id once per edition', () => {
    for (const set of sets) {
      expect(CODE_EDITIONS).toContain(set.edition);
      for (const rule of set.rules) expect(rule.code, rule.id).toBe(set.code);
    }
    for (const edition of CODE_EDITIONS) {
      const ids = idsOf(sets, edition);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every not-checked id is one of its own rules, for each edition it is listed for', () => {
    const ninthOnly = new Set(NOT_CHECKED.ninthEditionOnly ?? []);
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(idsOf(sets, edition));
      const listed = NOT_CHECKED.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !ninthOnly.has(id));
      expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    }
  });

  // EZD-616 (Settled row "Edition sentinels": R3-079 has an empty section_now, so it is registered for the 9th only).
  it('EZD-616 holds R3-079 to R3-112 for the 9th Edition, and all but R3-079 for the 8th', () => {
    const range: string[] = [];
    for (let n = 79; n <= 112; n++) range.push(`R3-${String(n).padStart(3, '0')}`);
    expect(idsOf(sets, 'fbc9_nec2023')).toEqual(range);
    expect(idsOf(sets, 'fbc8_nec2020')).toEqual(range.filter((id) => id !== 'R3-079'));
    // EZD-672 (Q-0791): R3-079 runs on a New EV charger in a Garage, so no 9th-only id is left in the not-checked list.
    expect(NOT_CHECKED.ninthEditionOnly).toBeUndefined();
  });
});
