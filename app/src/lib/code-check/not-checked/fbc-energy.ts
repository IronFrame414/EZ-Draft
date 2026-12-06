// EZD-623 slot · Code rules: Energy Conservation (1 of 1): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-623 (vault/build/assumptions/EZD-623.md; EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot
// draw"): attic insulation added (EN-009), fireplaces (EN-014), recirculation (EN-028), ventilation intakes and flow
// testing (EN-035, EN-036), dehumidifiers (EN-040), gas lighting (EN-042), skylights (EN-058, EZD-620 "not drawn") and
// glass-only or lamp-only repairs (EN-063) are not in the model. EN-036 is 9th Edition only.
// EZD-649 (Q-0789): EN-058 runs on the skylight, so it leaves this list.
// EZD-654 (Q-0789): EN-014 runs on a New wood-burning fireplace, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-623',
  ruleIds: ['EN-009', 'EN-028', 'EN-035', 'EN-036', 'EN-040', 'EN-042', 'EN-063'],
  ninthEditionOnly: ['EN-036'],
};
