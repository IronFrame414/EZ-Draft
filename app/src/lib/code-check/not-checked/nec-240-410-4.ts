// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-637 (vault/build/assumptions/EZD-637.md): NE3-173 (roof decking is not drawn), NE3-185 (end-to-end under-cabinet
// and strip lights are not drawn), NE3-193 (lighting track rating and load: not drawn in needs-fields.ts), NE3-196
// (decorative lighting strings are not drawn) and NE3-197 (a reused or salvaged light is not marked; 2023 only). The
// geometry rules' NOT_CHECKED_IDS holds the same list; the slot test compares them.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-637',
  ruleIds: ['NE3-173', 'NE3-185', 'NE3-193', 'NE3-196', 'NE3-197'],
  ninthEditionOnly: ['NE3-197'],
};
