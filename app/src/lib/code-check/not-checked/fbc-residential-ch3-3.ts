// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-616 (vault/build/assumptions/EZD-616.md Settled rows "Rules on things the model cannot draw" and "Reminder
// triggers"): R3-079 to R3-112. Vehicle lifts and EV chargers (R3-079, 9th Edition only), decks and porches over an
// escape window (R3-085), stairs and vertical egress (R3-094, R3-096 to R3-105, R3-109), handrails (R3-106 to R3-108),
// lofts (R3-110), ramps (R3-111) and guards (R3-112) cannot be drawn yet (phase 57, Q-0789).
// EZD-646 (Q-0789): R3-094 and R3-096 to R3-109 run on the stair, so they leave this list.
// EZD-648 (Q-0789): R3-110 to R3-112 run on the loft, ramp and guard, so they leave this list.
// EZD-672 (Q-0791): R3-079 appears with a New EV charger in a Garage (9th Edition only), so it leaves this list; its
// vehicle-lift part stays not placed (vault/build/assumptions/EZD-672.md Settled "Parts not modeled and Reminder
// triggers").
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-616',
  ruleIds: [
    'R3-085',
  ],
};
