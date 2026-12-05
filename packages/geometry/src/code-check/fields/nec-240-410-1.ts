// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-634 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-634 adds no field: every value its rules read is already declared. The Needs data rules read their catalog needs
// fields through ../needs-fields.ts (shared_neutral, top_handle_height, panel_role, neutral_isolated, separate_building,
// water_pipe_material, existing_three_wire, framing_material, act_grid, runs_through_attic, design_ambient_temp); NE3-005
// also reads NE2-037's handle_tie and NE2-036's shares_neutral_with. NE3-055 keeps its read of service_conductors and
// service_conductor_material in ./nec-100-230-1.ts, where EZD-630 declared it for this rule; a read given twice throws.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = { ticket: 'EZD-634', fields: [], reads: {} };
