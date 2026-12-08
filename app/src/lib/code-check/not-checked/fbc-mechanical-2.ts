// EZD-625 slot · Code rules: Mechanical (2 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-625 (EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot draw"): microwaves over a range
// (M-064, phase 58), indoor grills (M-065), ducts in or near the ground (M-081), under-floor plenums (M-083), outdoor
// air intakes (M-085), oil and solid-fuel appliances, chimneys, vents and connectors (M-090 to M-099, phase 57), saunas,
// generators and boilers (M-102 to M-104, phase 57) and water heaters that also heat the house (M-108).
// EZD-651 (Q-0789): M-102 runs on a New electric sauna heater in a Sauna room, so it leaves this list.
// EZD-657 (Q-0789): M-090 to M-099 and M-104 run on the oil and solid-fuel appliances and the boiler, so they leave
// this list.
// EZD-658 (Q-0789): M-103 runs on a New standby generator, so it leaves this list.
// EZD-667 (Q-0791): M-064 runs on a New Over the range microwave, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-625',
  ruleIds: ['M-065', 'M-081', 'M-083', 'M-085', 'M-108'],
};
