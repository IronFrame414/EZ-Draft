// EZD-2061 AC-EZD-2061-1 and AC-EZD-2061-4: one rule set slot per remaining code rule ticket (and EZD-611c's, merged
// first), each listed once in ./rule-sets/index.ts and registered by ./registry.ts.
// EZD-2063 AC-EZD-2063-1: these tests check only what a rule ticket never changes, so filling a slot fails no test
// here: the registry is the fixed earlier sets (EZD-228, EZD-612, EZD-627, EZD-611b) plus whatever the slots return,
// computed from the slots. What a slot holds is tested in its own ./rule-sets/<slot>.test.ts.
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
import { fbcResidentialCh3RuleSets } from './fbc-residential-ch3-rules';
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
  // EZD-2034 (Q-0913): the company rules C-01 to C-10.
  ['EZD-2034', 'company', 'C-01 to C-10'],
];

const DIR = path.join(__dirname, 'rule-sets');
const GEOMETRY_RULES = path.resolve(__dirname, '../../../../packages/geometry/src/code-check/rules');
const slotFiles = readdirSync(DIR).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'index.ts' && f !== 'slot.ts');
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

  it('AC-EZD-2061-1: each slot after EZD-611c has its own geometry rule file, reached through the package subpath', () => {
    // EZD-2063: only that the file exists; whether the slot imports it is the slot's own business.
    for (const file of slotFiles.filter((f) => f !== 'fbc-residential-ch3-2.ts')) {
      const slug = file.replace(/\.ts$/, '');
      expect(existsSync(path.join(GEOMETRY_RULES, slug, 'index.ts')), file).toBe(true);
    }
  });

  it('EZD-2063 AC-EZD-2063-1: each slot has its own test file next to it', () => {
    for (const file of slotFiles) expect(existsSync(path.join(DIR, file.replace(/\.ts$/, '.test.ts'))), file).toBe(true);
  });

  it('AC-EZD-2063-1: the registry holds the earlier rule sets, then whatever the slots return, once each', () => {
    const expected = [
      ...bathClearanceRuleSets(CODE_EDITIONS),
      ...ceilingRuleSets(CODE_EDITIONS),
      ...plumbingRuleSets1(CODE_EDITIONS),
      ...fbcResidentialCh3RuleSets(CODE_EDITIONS),
      ...RULE_SET_SLOTS.flatMap((slot) => slot.ruleSets(CODE_EDITIONS)),
    ];
    const registry = appRuleRegistry();
    for (const edition of CODE_EDITIONS) {
      const ids = idsOf(expected, edition);
      expect(new Set(ids).size, edition).toBe(ids.length);
      expect(registry.ruleIds(edition)).toEqual(ids);
      expect(idsOf(CODE_RULE_SETS, edition)).toEqual(ids);
    }
  });

  it('AC-EZD-2063-3: the note in registry.ts names the files a rule ticket edits and says it edits nothing shared', () => {
    const note = readFileSync(path.join(__dirname, 'registry.ts'), 'utf8');
    for (const file of [
      'rule-sets/<slot>.ts',
      'rules/<slot>/index.ts',
      'fields/<slot>.ts',
      'not-checked/<slot>.ts',
      'rule-sets/<slot>.test.ts',
      'fields/<slot>.test.ts',
    ])
      expect(note, file).toContain(file);
    expect(note).toContain('It edits nothing shared');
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
