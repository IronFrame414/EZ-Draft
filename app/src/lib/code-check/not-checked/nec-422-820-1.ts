// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-638 (vault/build/assumptions/EZD-630.md Settled "Rules on things the model cannot draw"; needs-fields.ts
// NOT_DRAWN): NE4-022 (central vacuum), NE4-026 (trash compactor), NE4-044 to 047 and 049 (fixed electric space
// heaters), NE4-051 to 056 (heating cables and mats; NE4-055 9th Edition only), NE4-057 (hard-wired motors other than
// appliances). The geometry rules' NOT_CHECKED_IDS holds the same list; the slot test compares them.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-638',
  ruleIds: [
    'NE4-022',
    'NE4-026',
    'NE4-044',
    'NE4-045',
    'NE4-046',
    'NE4-047',
    'NE4-049',
    'NE4-051',
    'NE4-052',
    'NE4-053',
    'NE4-054',
    'NE4-055',
    'NE4-056',
    'NE4-057',
  ],
  ninthEditionOnly: ['NE4-055'],
};
