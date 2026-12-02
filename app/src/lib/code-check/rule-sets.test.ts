// EZD-2061 AC-EZD-2061-1 and AC-EZD-2061-4: one rule set slot per remaining code rule ticket (and EZD-611c's, merged
// first), each listed once in ./rule-sets/index.ts and registered by ./registry.ts; an empty slot adds no rules, and
// the rules registered before (EZD-228, EZD-612, EZD-627, EZD-611b, EZD-611c) are exactly the registry's rules.
// Expected values: the ticket list and titles of AC-EZD-2061-1 (vault/tickets/tickets.json).
// AC-EZD-2061-5 (the gate passes): these tests, the scoped tests of AC-EZD-2061-3 and every existing code check test
// run in the gate (scripts/check.mjs) against the slot registry, so the gate passing proves the restructure changed no
// result.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { plumbingRuleSets1, type RuleSet } from '@ezdraft/geometry';
import { bathClearanceRuleSets } from '@ezdraft/geometry/checks';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../code-edition/editions';
import { ceilingRuleSets } from './ceiling-rules';
import { fbcConstruction1RuleSets } from './fbc-construction-rules';
import { fbcResidentialCh3RuleSets } from './fbc-residential-ch3-rules';
import { fbcResidentialCh3bRuleSets } from './fbc-residential-ch3b-rules';
import { appRuleRegistry, CODE_RULE_SETS } from './registry';
import { RULE_SET_SLOTS } from './rule-sets';
import { slotRuleSets } from './rule-sets/slot';

const SLOTS: ReadonlyArray<[ticket: string, code: string, part: string]> = [
  ['EZD-611c', 'Florida Residential', 'Ch. 3 (2 of 4)'],
  ['EZD-616', 'Florida Residential', 'Ch. 3 (3 of 4)'],
  ['EZD-617', 'Florida Residential', 'Ch. 3 (4 of 4)'],
  ['EZD-618', 'Existing Building', '(1 of 1)'],
  ['EZD-621', 'Florida construction chapters', '(1 of 2)'],
  ['EZD-622', 'Florida construction chapters', '(2 of 2)'],
  ['EZD-623', 'Energy Conservation', '(1 of 1)'],
  ['EZD-624', 'Mechanical', '(1 of 2)'],
  ['EZD-625', 'Mechanical', '(2 of 2)'],
  ['EZD-626', 'Fuel gas', '(1 of 1)'],
  ['EZD-628', 'Plumbing', '(2 of 3)'],
  ['EZD-629', 'Plumbing', '(3 of 3)'],
  ['EZD-630', 'NEC', 'Art. 100-230 (1 of 4)'],
  ['EZD-631', 'NEC', 'Art. 100-230 (2 of 4)'],
  ['EZD-632', 'NEC', 'Art. 100-230 (3 of 4)'],
  ['EZD-633', 'NEC', 'Art. 100-230 (4 of 4)'],
  ['EZD-634', 'NEC', 'Art. 240-410 (1 of 4)'],
  ['EZD-635', 'NEC', 'Art. 240-410 (2 of 4)'],
  ['EZD-636', 'NEC', 'Art. 240-410 (3 of 4)'],
  ['EZD-637', 'NEC', 'Art. 240-410 (4 of 4)'],
  ['EZD-638', 'NEC', 'Art. 422-820 (1 of 2)'],
  ['EZD-639', 'NEC', 'Art. 422-820 (2 of 2)'],
];

// The slots their tickets have filled; every other slot is still empty.
const FILLED: ReadonlySet<string> = new Set(['EZD-611c', 'EZD-621']);

const DIR = path.join(__dirname, 'rule-sets');
const GEOMETRY_RULES = path.resolve(__dirname, '../../../../packages/geometry/src/code-check/rules');
const slotFiles = readdirSync(DIR).filter((f) => f.endsWith('.ts') && f !== 'index.ts' && f !== 'slot.ts');
const idsOf = (sets: readonly RuleSet[], edition: string) =>
  sets.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-2061 rule set slots', () => {
  it('AC-EZD-2061-1: one slot per code rule ticket, with its code and part', () => {
    expect(RULE_SET_SLOTS.map((s) => [s.ticket, s.code, s.part])).toEqual(SLOTS);
  });

  it('AC-EZD-2061-4: every slot file is listed once, and its header names its ticket, code and part', () => {
    expect(slotFiles).toHaveLength(SLOTS.length);
    const index = readFileSync(path.join(DIR, 'index.ts'), 'utf8');
    const headers = slotFiles.map((file) => {
      const slug = file.replace(/\.ts$/, '');
      expect(index.match(new RegExp(`from '\\./${slug}';`, 'g')) ?? [], file).toHaveLength(1);
      return readFileSync(path.join(DIR, file), 'utf8').split('\n')[0];
    });
    for (const [ticket, code, part] of SLOTS) {
      const header = headers.filter((h) => h.startsWith(`// ${ticket} slot · `));
      expect(header, ticket).toHaveLength(1);
      expect(header[0]).toContain(`(code: ${code}; part: ${part})`);
    }
  });

  it('AC-EZD-2061-1: each slot still to fill reaches its own geometry rule file through the package subpath', () => {
    for (const file of slotFiles.filter((f) => f !== 'fbc-residential-ch3-2.ts')) {
      const slug = file.replace(/\.ts$/, '');
      expect(readFileSync(path.join(DIR, file), 'utf8')).toContain(
        `from '@ezdraft/geometry/code-check/rules/${slug}';`,
      );
      expect(existsSync(path.join(GEOMETRY_RULES, slug, 'index.ts')), file).toBe(true);
    }
  });

  it('AC-EZD-2061-4: an empty slot adds no rules; EZD-611c\'s slot gives its rules unchanged', () => {
    for (const slot of RULE_SET_SLOTS.filter((s) => !FILLED.has(s.ticket))) {
      expect(slot.ruleSets(CODE_EDITIONS), slot.ticket).toEqual([]);
    }
    const ch3b = RULE_SET_SLOTS.find((s) => s.ticket === 'EZD-611c');
    expect(ch3b?.ruleSets(CODE_EDITIONS)).toEqual(fbcResidentialCh3bRuleSets(CODE_EDITIONS));
  });

  it('AC-EZD-2061-4: the registry holds exactly the rules registered before, once each', () => {
    const before = [
      ...bathClearanceRuleSets(CODE_EDITIONS),
      ...ceilingRuleSets(CODE_EDITIONS),
      ...plumbingRuleSets1(CODE_EDITIONS),
      ...fbcResidentialCh3RuleSets(CODE_EDITIONS),
      ...fbcResidentialCh3bRuleSets(CODE_EDITIONS),
      // EZD-621: the first slot filled after EZD-2061.
      ...fbcConstruction1RuleSets(CODE_EDITIONS),
    ];
    const registry = appRuleRegistry();
    for (const edition of CODE_EDITIONS) {
      expect(registry.ruleIds(edition)).toEqual(idsOf(before, edition));
      expect(idsOf(CODE_RULE_SETS, edition)).toEqual(idsOf(before, edition));
    }
  });

  it('slotRuleSets gives one set per edition and code volume, and none for no rules', () => {
    const rule = (id: string, code: string) =>
      ({ id, code, type: 'reminder', trigger: 'new_work', sections: {}, url: null, appliesTo: ['room'] }) as const;
    expect(slotRuleSets(CODE_EDITIONS, [])).toEqual([]);
    const a = rule('NE2-900', 'NEC');
    const b = rule('EN-900', 'FBC-EC');
    expect(slotRuleSets(['fbc9_nec2023'], [a, b, rule('NE2-901', 'NEC')])).toEqual([
      { code: 'NEC', edition: 'fbc9_nec2023', rules: [a, rule('NE2-901', 'NEC')] },
      { code: 'FBC-EC', edition: 'fbc9_nec2023', rules: [b] },
    ]);
  });
});
