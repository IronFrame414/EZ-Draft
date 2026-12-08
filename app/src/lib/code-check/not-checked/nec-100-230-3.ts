// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-632 (vault/build/assumptions/EZD-630.md Settled "Triggers" and "Rules on things the model cannot draw"):
// NE2-107 (new dwellings only), NE2-108 (porch, deck or balcony), NE2-112 (accessory buildings), NE2-113 (basements),
// NE2-115 (foyers). The geometry rules' NOT_CHECKED_IDS holds the same list; the slot test compares them.
// EZD-670 (Q-0791): NE2-108 runs on Porch or lanai rooms and NE2-115 on Foyers, so they leave this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-632',
  ruleIds: ['NE2-107', 'NE2-112', 'NE2-113'],
};
