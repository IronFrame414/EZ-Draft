// EZD-628 slot · Code rules: Plumbing (2 of 3): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-628 (EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot draw"; RULE_NEEDS P-071
// NOT_DRAWN): walk-in tub doors (P-057), laundry tubs (P-060), whirlpool pumps (P-068, P-069), bidets and bidet seats (P-070, P-071, P-074), mixing valves (P-076, EZD-662), bottom-fed tanks (P-090), solar
// water heating (P-091), hose bibbs (P-097), irrigation (P-098) and backflow preventers (P-099, EZD-662).
// EZD-661 (Q-0789): P-066 runs on the floor drain and leaves the list.
// EZD-662 (Q-0789): P-076, P-098 and P-099 run on the valves and leave the list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-628',
  ruleIds: [
    'P-057', 'P-060', 'P-068', 'P-069', 'P-070', 'P-071', 'P-074', 'P-090', 'P-091', 'P-097',
  ],
};
