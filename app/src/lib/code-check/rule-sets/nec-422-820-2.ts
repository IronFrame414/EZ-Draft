// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2) (code: NEC; part: Art. 422-820 (2 of 2)). Made empty by EZD-2061; EZD-639
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-422-820-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-422-820-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-639: NE4-064 is new in the 9th Edition and NE4-085, 121 to 123 are FBC-R, so the slot returns the geometry
// package's own sets (slot.ts: "A slot whose rules differ by edition returns its own sets instead"), with the three
// smoke alarm rules built here. They share their sections with EZD-617's R3-121, R3-124 and R3-125 (FBC-R R314.3,
// R314.4, R314.6), so they follow its alarms and give one result per defect (vault/build/assumptions/EZD-639.md
// Settled "Smoke alarms beside EZD-617"; EZD-630 Settled "Triggers": every alarm when R3-117 fires, New alarms
// otherwise):
// - NE4-121 (R314.6, Needs data): one field with R3-125, Alarm power, and one result, R3-125's, which comes first in
//   the catalog (EZD-630 Settled "One result for one defect": R3-125 before NE4-121). NE4-121 runs R3-125's own test,
//   so the value it names is the same, and is never listed on its own; R3-125's detail lines name it (en.ts
//   office.check_detail.r3_125.*).
// - NE4-122 (R314.4, Reminder): no separate Checklist item; R3-124's result names it (office.check_detail.r3_124.*).
// - NE4-123 (R314.3, Automatic): the bath-door part is R3-121's result, which names it (office.check_detail.r3_121.fail);
//   NE4-123 lists the supply-register and fan-blade parts on the alarms R3-121 tests (geometry alarmClearance).
import type { CodeRule, ModelObject, RuleContext, RuleSet } from '@ezdraft/geometry';
import {
  alarmClearance,
  nec422820Part2Rule,
  necRuleSets422820Part2,
} from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import { FBC_R_CH3_4_RULES } from '../fbc-residential-ch3d-rules';
import { GENERATOR_NEC_IDS, GENERATOR_NEC_RULES } from '../generator-rules';
import { defineRuleSetSlot } from './slot';

const r3 = (id: string): CodeRule => {
  const r = FBC_R_CH3_4_RULES.find((x) => x.id === id);
  if (r === undefined) throw new Error(`EZD-639: ${id} is not registered (EZD-617)`);
  return r;
};
const R3_121 = r3('R3-121');
const R3_125 = r3('R3-125');

// The alarms R3-121 and R3-125 test: every smoke alarm when R3-117 fires, New ones otherwise.
const testedAlarm = (o: ModelObject, ctx: RuleContext) => R3_121.when?.(o, ctx) ?? false;

// Never listed on its own: its one result is the earlier rule's (above).
const listedUnder = (): boolean => false;

/** NE4-121's test: R3-125's own (Alarm power: hard-wired with battery backup, or sealed 10-year in a repair or Level 1). */
export const alarmPowerTest = R3_125.test as NonNullable<CodeRule['test']>;

/** The app's rules of the range (geometry APP_RULE_IDS). */
export const APP_RULES: readonly CodeRule[] = [
  nec422820Part2Rule({
    id: 'NE4-121',
    appliesTo: ['device'],
    when: listedUnder,
    test: alarmPowerTest,
  }),
  nec422820Part2Rule({ id: 'NE4-122', appliesTo: ['device'], when: listedUnder }),
  nec422820Part2Rule({
    id: 'NE4-123',
    appliesTo: ['device'],
    when: testedAlarm,
    test: alarmClearance,
  }),
];

// EZD-658 (Q-0789): the geometry range registers NE4-074 to NE4-078 and NE4-081 as not checked (they apply to
// nothing); the Standby generator switches them on, so each is put in its place by the rule of generator-rules.ts
// (same id, code and section), keeping one rule per id and the catalog order.
const GENERATOR_BY_ID = new Map(GENERATOR_NEC_RULES.map((r) => [r.id, r]));
const withGeneratorRules = (sets: RuleSet[]): RuleSet[] =>
  sets.map((set) =>
    set.rules.some((r) => GENERATOR_BY_ID.has(r.id))
      ? { ...set, rules: set.rules.map((r) => GENERATOR_BY_ID.get(r.id) ?? r) }
      : set,
  );
/** The ids the Standby generator switches on in this range (EZD-658). */
export const GENERATOR_IDS: readonly string[] = GENERATOR_NEC_IDS;

export const slot = defineRuleSetSlot({
  ticket: 'EZD-639',
  code: 'NEC',
  part: 'Art. 422-820 (2 of 2)',
  ruleSets: (editions) => withGeneratorRules(necRuleSets422820Part2(editions, APP_RULES)),
});
