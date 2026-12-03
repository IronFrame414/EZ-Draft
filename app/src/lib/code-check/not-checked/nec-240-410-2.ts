// EZD-635 slot · Code rules: NEC Art. 240-410 (2 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-635: Reminders whose trigger is not in the model: a surface extension (NE3-076), equipment hung on a box
// (NE3-083), weight-supporting ceiling receptacles (NE3-084), AC cable (NE3-087), crawl spaces (NE3-092), boxless
// devices (NE3-098) and flexible conduit (NE3-104, NE3-105, NE3-107). No wiring method choice names them.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-635',
  ruleIds: ['NE3-076', 'NE3-083', 'NE3-084', 'NE3-087', 'NE3-092', 'NE3-098', 'NE3-104', 'NE3-105', 'NE3-107'],
};
