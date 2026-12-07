// EZD-629 slot · Code rules: Plumbing (3 of 3): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-629 (EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot draw"; RULE_NEEDS P-136 and P-150
// NOT_DRAWN; vault/build/assumptions/EZD-629.md): PEX manifolds (P-109), the water service used for grounding (P-113,
// 9th Edition only), water treatment units (P-121), future rough-ins (P-130), cleanouts (P-135 to P-138), sewage
// ejectors, backwater valves, pipe bursting and relining (P-142 to P-145), vent terminals (P-148 to P-150), waste stack,
// circuit and combination waste and vent systems (P-159 to P-161) and air admittance valves (P-165 to P-167, EZD-662).
// EZD-661 (Q-0789): P-170 runs on the floor drain and leaves the list.
// EZD-662 (Q-0789): P-143, P-165, P-166 and P-167 run on the valves and leave the list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-629',
  ruleIds: [
    'P-109', 'P-113', 'P-121', 'P-130', 'P-135', 'P-136', 'P-137', 'P-138', 'P-142', 'P-144', 'P-145',
    'P-148', 'P-149', 'P-150', 'P-159', 'P-160', 'P-161',
  ],
  ninthEditionOnly: ['P-113'],
};
