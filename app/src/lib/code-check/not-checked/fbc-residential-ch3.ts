// EZD-611b · Code rules: Florida Residential Ch. 3 (1 of 4): its not-checked rule ids (vault/build/assumptions/EZD-611b.md
// Settled rows 5 and 6), R3-001 to R3-045. Moved here unchanged from ../not-checked.ts by EZD-2063.
// EZD-646 (Q-0789): R3-025, R3-030 and R3-045 run on the stair, so they leave this list.
// EZD-650 (Q-0789): R3-004 runs on the garage door, so it leaves this list.
// EZD-670 (Q-0791): R3-006 appears on Porch or lanai and Sunroom rooms, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-611b',
  ruleIds: [
    'R3-005',
    'R3-024',
    'R3-027',
    'R3-034',
    'R3-036',
    'R3-041',
    'R3-042',
  ],
  // R3-036 has a section in the 9th Edition only (catalog section_now empty): not registered for the 8th.
  ninthEditionOnly: ['R3-036'],
};
