// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-616 (vault/build/assumptions/EZD-616.md Settled rows "Rules on things the model cannot draw" and "Reminder
// triggers"): R3-079 to R3-112. Vehicle lifts and EV chargers (R3-079, 9th Edition only), decks and porches over an
// escape window (R3-085), stairs and vertical egress (R3-094, R3-096 to R3-105, R3-109), handrails (R3-106 to R3-108),
// lofts (R3-110), ramps (R3-111) and guards (R3-112) cannot be drawn yet (phase 57, Q-0789).
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-616',
  ruleIds: [
    'R3-079',
    'R3-085',
    'R3-094',
    'R3-096',
    'R3-097',
    'R3-098',
    'R3-099',
    'R3-100',
    'R3-101',
    'R3-102',
    'R3-103',
    'R3-104',
    'R3-105',
    'R3-106',
    'R3-107',
    'R3-108',
    'R3-109',
    'R3-110',
    'R3-111',
    'R3-112',
  ],
  ninthEditionOnly: ['R3-079'],
};
