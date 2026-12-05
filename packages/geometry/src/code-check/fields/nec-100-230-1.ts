// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-630 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Values the Automatic rules read that no needs string names":
// "EZD-630 the panel, utility-point and shared-neutral fields"; Open rows):
// - panel_width, panel_depth: the panel's enclosure size, read by the working space (NE2-020, 021, 025) and the
//   dedicated space (NE2-028). Width not set reads as 30 in. for the working space.
// - shares_neutral_with: the circuit a multiwire circuit shares its neutral with, typed as that circuit's name or its
//   space number on the same panel (NE2-036).
// - bus_rating, fed_from_circuit, service_conductors and service_conductor_material: the other panel fields the same
//   Settled row gives EZD-630 (EZD-620 did not add them), read by later tickets' rules (NE2-127, 128, 160, NE3-055,
//   161). Fed from circuit is typed as the feeding circuit's name or number; Service conductors as the size (e.g. 4/0).
// The electric point's circuit and protection are attributes of the point itself (schema/utility-point.ts).
import { CIRCUIT, PANEL, TEXT, num, pick } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-630',
  fields: [
    { key: 'panel_width', place: [PANEL], input: num('in') },
    { key: 'panel_depth', place: [PANEL], input: num('in') },
    { key: 'bus_rating', place: [PANEL], input: num('amps', true) },
    { key: 'fed_from_circuit', place: [PANEL], input: TEXT },
    { key: 'service_conductors', place: [PANEL], input: TEXT },
    { key: 'service_conductor_material', place: [PANEL], input: pick('copper', 'aluminum') },
    { key: 'shares_neutral_with', place: [CIRCUIT], input: TEXT },
  ],
  reads: {
    'NE2-020': ['panel_width'],
    'NE2-021': ['panel_width'],
    'NE2-025': ['panel_width'],
    'NE2-028': ['panel_width', 'panel_depth'],
    'NE2-036': ['shared_neutral', 'shares_neutral_with'],
    // The readers the Settled row names for the other panel fields, not built yet (EZD-620's needs test asks that every
    // field is read by some rule). The ticket that builds one of these rules moves its line to its own slot's reads
    // (withSlotReads stops with "rule … reads are given twice (EZD-630)" until it does).
    'NE2-127': ['fed_from_circuit'],
    'NE2-128': ['fed_from_circuit'],
    'NE2-160': ['service_conductors', 'service_conductor_material'],
    'NE3-055': ['service_conductors', 'service_conductor_material'],
    'NE3-161': ['bus_rating', 'fed_from_circuit'],
  },
};
