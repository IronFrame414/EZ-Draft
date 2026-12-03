// EZD-636 slot · Code rules: NEC Art. 240-410 (3 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-636 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { NOT_CHECKED_IDS } from '@ezdraft/geometry/code-check/rules/nec-240-410-3';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-240-410-3';
import { slot } from './nec-240-410-3';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-636 rule set slot', () => {
  it('is EZD-636\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-636');
    expect(NOT_CHECKED.ticket).toBe('EZD-636');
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

  it('EZD-636: lists as not checked exactly the rules the geometry package never runs; NE3-128 and NE3-147 are 9th only', () => {
    expect(NOT_CHECKED.ruleIds).toEqual(NOT_CHECKED_IDS);
    expect(NOT_CHECKED.ninthEditionOnly ?? []).toEqual([]);
    expect(idsOf(sets, 'fbc9_nec2023')).toHaveLength(46);
    expect(idsOf(sets, 'fbc8_nec2020')).toHaveLength(44);
    expect(idsOf(sets, 'fbc8_nec2020')).not.toContain('NE3-128');
    expect(idsOf(sets, 'fbc8_nec2020')).not.toContain('NE3-147');
  });
});
