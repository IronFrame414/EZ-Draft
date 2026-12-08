// EZD-2034 slot · Company rules C-01 to C-10: its not-checked rule ids. Every company rule runs on objects the model
// draws (Q-0913), so the list is empty. ./index.ts already collects this file; it imports no rules.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-2034',
  ruleIds: [],
};
