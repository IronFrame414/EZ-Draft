// EZD-625 slot · Code rules: Mechanical (2 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-625 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-625: its Needs data fields are already declared (EZD-620). New: the cooking surface height of a range or cooktop
// (assumptions EZD-616 Settled "Values that Automatic rules read but no needs string names": EZD-625 adds it), which
// M-100 measures from. The Automatic rules that read a typed value: M-071 the exhaust fan's airflow (Settled "M-071
// local exhaust rates") and M-100 the cooking surface height. M-084, M-088 and M-089 read only the plan.
import { num, t } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-625',
  fields: [{ key: 'cooking_surface_height', place: [t('fixture', 'range', 'cooktop')], input: num('in') }],
  reads: {
    'M-071': ['fan_cfm'],
    'M-100': ['cooking_surface_height'],
  },
};
