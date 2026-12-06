// EZD-622 slot · Code rules: Florida construction chapters (2 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-622 (vault/build/assumptions/EZD-622.md): Florida Residential construction chapters, RC-055 to RC-108. New or
// repaired trusses (RC-072) and unvented attics (RC-077, RC-078) are not in the model.
// EZD-654 (Q-0789): the fireplace, chimney and masonry heater rules RC-083 to RC-108 run on the fireplace, so they leave
// this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-622',
  ruleIds: ['RC-072', 'RC-077', 'RC-078'],
};
