// EZD-611c slot · Code rules: Florida Residential Ch. 3 (2 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-611c adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { fbcResidentialCh3bRuleSets } from '../fbc-residential-ch3b-rules';
import { NOT_CHECKED } from '../not-checked/fbc-residential-ch3-2';
import { slot } from './fbc-residential-ch3-2';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-611c rule set slot', () => {
  it('is EZD-611c\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-611c');
    expect(NOT_CHECKED.ticket).toBe('EZD-611c');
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

  it('gives EZD-611c\'s rules unchanged (moved here from rule-sets.test.ts by EZD-2063)', () => {
    expect(slot.ruleSets(CODE_EDITIONS)).toEqual(fbcResidentialCh3bRuleSets(CODE_EDITIONS));
  });
});
