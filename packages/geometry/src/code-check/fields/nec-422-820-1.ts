// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-638 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-638: empty on purpose. Every value its rules read is already a declared field (needs-fields.ts: gfci_location,
// nameplate_amps, nameplate_watts, nameplate_volts, max_breaker, cord_connected, fan_rated_box, disconnect_method,
// accessible, mca, mocp) or an attribute of the model (the electric point's circuit and protection, the fan's Blade span,
// the circuit's breaker and wire), and its only Automatic reads are of those attributes.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = { ticket: 'EZD-638', fields: [], reads: {} };
