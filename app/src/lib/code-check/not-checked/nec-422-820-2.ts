// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-639 (vault/build/assumptions/EZD-630.md Settled "Rules on things the model cannot draw", "Ids that phase 57
// switches on", "Triggers"; assumptions/EZD-639.md Settled "NE4-076 to 081 and NE4-104 to 114"): NE4-066 and 070 to 073
// (room A/C), 067 (disconnect symbol), 074 to 078 and 081 (standby generator, EZD-658), 079 and 080 (portable
// generator inlet), 082 and 083 (solar PV), 084 to 086 (home battery), 087 to 095 (EV charger), 104 to 114 (pool and
// spa, EZD-660), 125 (fire alarm panel), 126 (new dwellings only) and 131 (fiber). The geometry rules' NOT_CHECKED_IDS
// holds the same list; the slot test compares them.
// EZD-658 (Q-0789; Settled "NE4-078"): NE4-074 to NE4-078 and NE4-081 run on a New standby generator
// (generator-rules.ts GENERATOR_NEC_RULES), so they leave this list; the geometry list still holds them, and the slot
// test compares this list with it less those ids. NE4-079 and NE4-080 (portable generator inlet) stay. NE4-121 and NE4-122 are checked, under R3-125 and R3-124.
// EZD-660 (Q-0789): NE4-104 to NE4-114 run on the pool and spa (geometry rules/nec-422-820-2/pool-spa.ts), so they leave
// this list and the geometry list together.
// EZD-669 (Q-0791): NE4-067 runs on each New air handler and condenser (a disconnect serving it within sight, with its
// working space), so it leaves this list and the geometry list together.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-639',
  ruleIds: [
    'NE4-066',
    'NE4-070',
    'NE4-071',
    'NE4-072',
    'NE4-073',
    'NE4-079',
    'NE4-080',
    'NE4-082',
    'NE4-083',
    'NE4-084',
    'NE4-085',
    'NE4-086',
    'NE4-087',
    'NE4-088',
    'NE4-089',
    'NE4-090',
    'NE4-091',
    'NE4-092',
    'NE4-093',
    'NE4-094',
    'NE4-095',
    'NE4-125',
    'NE4-126',
    'NE4-131',
  ],
};
