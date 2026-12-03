// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-616 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-616 (vault/build/assumptions/EZD-616.md Settled rows "Exterior wall and exterior opening" and "Values that
// Automatic rules read but no needs string names"): a wall's Exterior wall value (not set: the plan decides); an escape
// window's net clear opening height and width and whether it is a grade-floor opening; a door's clear width and clear
// height and the Required egress door tick. Until set, the rules reading them give cannot-check naming them.
import { DOOR, WALL, WINDOW, YES_NO, num } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-616',
  fields: [
    { key: 'exterior_wall', place: [WALL], input: YES_NO },
    { key: 'net_clear_height', place: [WINDOW], input: num('in') },
    { key: 'net_clear_width', place: [WINDOW], input: num('in') },
    { key: 'grade_floor_opening', place: [WINDOW], input: YES_NO },
    { key: 'clear_width', place: [DOOR], input: num('in') },
    { key: 'clear_height', place: [DOOR], input: num('in') },
    { key: 'required_egress_door', place: [DOOR], input: YES_NO },
  ],
  reads: {
    'R3-080': ['exterior_wall', 'window_faces', 'window_type'],
    'R3-082': ['exterior_wall', 'net_clear_opening', 'grade_floor_opening'],
    'R3-083': ['exterior_wall', 'net_clear_height', 'net_clear_width'],
    'R3-084': ['exterior_wall'],
    'R3-087': ['exterior_wall', 'clear_width', 'clear_height'],
    'R3-089': ['exterior_wall', 'required_egress_door'],
    'R3-090': ['exterior_wall', 'required_egress_door', 'clear_width', 'clear_height'],
  },
};
