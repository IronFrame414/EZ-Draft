// EZD-621 slot · Code rules: Florida construction chapters (1 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-621 (vault/build/assumptions/EZD-621.md): Florida Residential construction chapters, RC-001 to RC-054. Floor framing
// and trusses (RC-003, RC-005, RC-006), glass block (RC-030 to RC-034), garage doors (RC-040), one-of-a-kind or
// substituted-component exterior doors and other assemblies (RC-039, RC-041, RC-048), mulled units (RC-046) and interior
// masonry veneer (RC-051) cannot be drawn or are not in the model. Moved here unchanged from ../not-checked.ts by EZD-2063.
// EZD-650 (Q-0789): RC-040 runs on the garage door, so it leaves this list.
// EZD-652 (Q-0789): RC-030 to RC-034 run on the glass block wall and window, so they leave this list.
// EZD-654 (Q-0789): RC-051 runs on a fireplace with a masonry veneer surround, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-621',
  ruleIds: [
    'RC-003',
    'RC-005',
    'RC-006',
    'RC-039',
    'RC-041',
    'RC-046',
    'RC-048',
  ],
};
