// EZD-621 slot · Code rules: Florida construction chapters (1 of 2): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-621 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { fbcConstruction1RuleSets } from '../fbc-construction-rules';
import { NOT_CHECKED } from '../not-checked/fbc-construction-1';
import { slot } from './fbc-construction-1';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-621 rule set slot', () => {
  it('is EZD-621\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-621');
    expect(NOT_CHECKED.ticket).toBe('EZD-621');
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

  it('gives EZD-621\'s rules, RC-001 to RC-054 (moved here from rule-sets.test.ts by EZD-2063)', () => {
    for (const edition of CODE_EDITIONS) expect(idsOf(sets, edition)).toEqual(idsOf(fbcConstruction1RuleSets(CODE_EDITIONS), edition));
  });
});
