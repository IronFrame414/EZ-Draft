// EZD-622 slot · Code rules: Florida construction chapters (2 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-622 (vault/build/assumptions/EZD-622.md): Florida Residential construction chapters, RC-055 to RC-108. New or
// repaired trusses (RC-072) and unvented attics (RC-077, RC-078) are not in the model; fireplaces, chimneys and masonry
// heaters (RC-083 to RC-108) cannot be drawn (EZD-620 "not drawn" row, Q-0789).
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-622',
  ruleIds: [
    'RC-072',
    'RC-077',
    'RC-078',
    'RC-083',
    'RC-084',
    'RC-085',
    'RC-086',
    'RC-087',
    'RC-088',
    'RC-089',
    'RC-090',
    'RC-091',
    'RC-092',
    'RC-093',
    'RC-094',
    'RC-095',
    'RC-096',
    'RC-097',
    'RC-098',
    'RC-099',
    'RC-100',
    'RC-101',
    'RC-102',
    'RC-103',
    'RC-104',
    'RC-105',
    'RC-106',
    'RC-107',
    'RC-108',
  ],
};
