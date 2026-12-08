// EZD-2063 AC-EZD-2063-2: each rule set slot declares its not-checked rule ids in a file of its own here, which
// ./index.ts collects and ../not-checked.ts reads, so a rule ticket adds its ids without editing either. The results
// panel still loads only these lists, never the rules. Expected values: the lists of EZD-611b, EZD-611c and EZD-621
// (vault/build/assumptions/EZD-611b.md Settled rows 5 and 6, vault/build/assumptions/EZD-621.md), as they were in
// ../not-checked.ts before EZD-2063.
// AC-EZD-2063-4 (the gate passes): these tests, the per-slot rule-sets/<slot>.test.ts and fields/<slot>.test.ts files,
// the shared slot tests and every existing code check test run in the gate (scripts/check.mjs), so the gate passing
// proves the restructure changed no rule, result or not-checked line.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import {
  FBC_R_CH3_2_NOT_CHECKED,
  FBC_R_CH3_NOT_CHECKED,
  FBC_R_CONSTRUCTION_1_NOT_CHECKED,
  notCheckedRuleIds,
} from '../not-checked';
import { RULE_SET_SLOTS } from '../rule-sets';
import { NOT_CHECKED_SLOTS } from './index';

const RULE_SETS_DIR = path.join(__dirname, '..', 'rule-sets');
const slugsIn = (dir: string, skip: readonly string[]) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !skip.includes(f))
    .map((f) => f.replace(/\.ts$/, ''))
    .sort();
const read = (file: string) => readFileSync(path.join(__dirname, file), 'utf8');

// EZD-646 (Q-0789): R3-025, R3-030, R3-045, R3-046, R3-071 and R3-072 run on the stair and leave the lists.
// EZD-650 (Q-0789): R3-004, R3-078 and RC-040 run on the garage door and leave the lists.
// EZD-670 (Q-0791): R3-006 appears on Porch or lanai and Sunroom rooms and leaves the list.
const CH3 = ['R3-005', 'R3-024', 'R3-027', 'R3-034', 'R3-036', 'R3-041', 'R3-042'];
// EZD-648 (Q-0789): R3-069 runs on the guard and leaves the list.
// EZD-649: R3-074 runs on the skylight. EZD-651 (Q-0789): R3-076 runs on the Carport room and leaves the list.
const CH3_2 = ['R3-073', 'R3-075'];
// EZD-652 (Q-0789): RC-030 to RC-034 run on the glass block wall and window and leave the list.
// EZD-654 (Q-0789): RC-051 runs on a fireplace with a masonry veneer surround and leaves the list.
const RC_1 = ['RC-003', 'RC-005', 'RC-006', 'RC-039', 'RC-041', 'RC-046', 'RC-048'];

describe('EZD-2063 AC-EZD-2063-2 not-checked lists per slot', () => {
  it('one not-checked file per rule set slot, plus EZD-611b\'s, each listed once in ./index.ts', () => {
    const slots = slugsIn(RULE_SETS_DIR, ['index.ts', 'slot.ts']);
    expect(slugsIn(__dirname, ['index.ts', 'slot.ts'])).toEqual([...slots, 'fbc-residential-ch3'].sort());
    const index = read('index.ts');
    for (const slug of [...slots, 'fbc-residential-ch3']) {
      expect(index.match(new RegExp(`from '\\./${slug}';`, 'g')) ?? [], slug).toHaveLength(1);
    }
  });

  it('each file is its rule set slot\'s ticket, named in its header, in the order of ../rule-sets/index.ts', () => {
    expect(NOT_CHECKED_SLOTS.map((s) => s.ticket)).toEqual(['EZD-611b', ...RULE_SET_SLOTS.map((s) => s.ticket)]);
    for (const slug of slugsIn(__dirname, ['index.ts', 'slot.ts'])) {
      const src = read(`${slug}.ts`);
      const ticket = /ticket: '([^']+)'/.exec(src)?.[1];
      expect(src.split('\n')[0], slug).toMatch(new RegExp(`^// ${ticket} `));
    }
  });

  it('imports no rules: the lists import only their shape, and ../not-checked.ts only these lists', () => {
    for (const slug of slugsIn(__dirname, ['index.ts', 'slot.ts'])) {
      const imports = read(`${slug}.ts`).match(/from '[^']+'/g) ?? [];
      expect(imports, slug).toEqual(["from './slot'"]);
    }
    for (const from of read('index.ts').match(/from '[^']+'/g) ?? []) expect(from).toMatch(/^from '\.\/[\w-]+'$/);
    expect(read('slot.ts')).not.toMatch(/\bimport\b/);
    const lists = readFileSync(path.join(__dirname, '..', 'not-checked.ts'), 'utf8').match(/from '[^']+'/g) ?? [];
    for (const from of lists) expect(from).toMatch(/^from '\.\/not-checked\/[\w-]+'$/);
  });

  it('the lists of EZD-611b, EZD-611c and EZD-621 are unchanged but for the stair ids (EZD-646)', () => {
    expect(FBC_R_CH3_NOT_CHECKED).toEqual(CH3);
    expect(FBC_R_CH3_2_NOT_CHECKED).toEqual(CH3_2);
    expect(FBC_R_CONSTRUCTION_1_NOT_CHECKED).toEqual(RC_1);
  });

  it('the Check list names them in catalog order; R3-036 (9th Edition only) is not named for the 8th', () => {
    const known = new Set([...CH3, ...CH3_2, ...RC_1]);
    expect(notCheckedRuleIds('fbc9_nec2023').filter((id) => known.has(id))).toEqual([...CH3, ...CH3_2, ...RC_1]);
    expect(notCheckedRuleIds('fbc8_nec2020').filter((id) => known.has(id))).toEqual(
      [...CH3, ...CH3_2, ...RC_1].filter((id) => id !== 'R3-036'),
    );
  });

  it('notCheckedRuleIds is every slot\'s ids, in slot order, less the 9th-Edition-only ids for the 8th', () => {
    for (const edition of CODE_EDITIONS) {
      expect(notCheckedRuleIds(edition)).toEqual(
        NOT_CHECKED_SLOTS.flatMap((s) =>
          s.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !(s.ninthEditionOnly ?? []).includes(id)),
        ),
      );
    }
  });
});
