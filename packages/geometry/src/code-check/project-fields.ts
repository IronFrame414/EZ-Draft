// EZD-620 (phase-06 EZD-620; 03e project added fields; vault/build/assumptions/EZD-620.md Settled rows 1, 3 and 5):
// the code field types and the project code fields, in order (the wizard's and Project settings' Code section), with
// the checks of a value. Kept apart from ./needs-fields.ts (the per-object fields and the rule map) so a page that
// shows only the project fields loads only this (CLAUDE.md rule 11).
import type { ObjectType } from '../schema';
import { FLORIDA_COUNTIES } from './project-data';

export type CodeFieldUnit =
  | 'in'
  | 'ft'
  | 'sq_ft'
  | 'sq_in'
  | 'cu_in'
  | 'psf'
  | 'psi'
  | 'mph'
  | 'gpm'
  | 'gpf'
  | 'gal'
  | 'cfm'
  | 'btuh'
  | 'amps'
  | 'watts'
  | 'volts'
  | 'ka'
  | 'lb'
  | 'usd'
  | 'deg_f'
  | 'lm_per_w'
  | 'count'
  | 'year'
  | 'percent'
  | 'r_value'
  | 'ratio';

export type CodeFieldInput =
  | { kind: 'yes_no' }
  | { kind: 'number'; unit: CodeFieldUnit; integer?: boolean }
  | { kind: 'text' }
  | { kind: 'select'; options: readonly string[] };

export type CodeFieldTarget = { type: ObjectType; kinds?: readonly string[] };

export type CodeFieldPlace = 'project' | 'computed' | 'model' | readonly CodeFieldTarget[];

export type CodeField = { key: string; place: CodeFieldPlace; input?: CodeFieldInput };

const YES_NO: CodeFieldInput = { kind: 'yes_no' };
const num = (unit: CodeFieldUnit, integer = false): CodeFieldInput =>
  integer ? { kind: 'number', unit, integer } : { kind: 'number', unit };
const pick = (...options: string[]): CodeFieldInput => ({ kind: 'select', options });

/** The project fields, in order (the wizard's and Project settings' Code section). */
export const PROJECT_CODE_FIELDS: readonly CodeField[] = [
  // Project fields: the ticket's list (03e project added fields) ...
  { key: 'county', place: 'project', input: { kind: 'select', options: FLORIDA_COUNTIES } },
  { key: 'wind_borne_debris', place: 'project', input: YES_NO },
  {
    key: 'flood_zone',
    place: 'project',
    input: pick('x', 'a', 'ae', 'ah', 'ao', 'coastal_a', 'v', 've'),
  },
  { key: 'base_flood_elevation', place: 'project', input: num('ft') },
  { key: 'year_built', place: 'project', input: num('year', true) },
  { key: 'sewer_or_septic', place: 'project', input: pick('sewer', 'septic') },
  { key: 'renovation_cost', place: 'project', input: num('usd') },
  { key: 'assessed_value', place: 'project', input: num('usd') },
  // ... and the other site values the needs column names (Settled row 3).
  { key: 'vult', place: 'project', input: num('mph', true) },
  { key: 'exposure_category', place: 'project', input: pick('b', 'c', 'd') },
  { key: 'mean_roof_height', place: 'project', input: num('ft') },
  { key: 'seaward_of_cccl', place: 'project', input: YES_NO },
  { key: 'change_of_use', place: 'project', input: YES_NO },
  {
    key: 'dwelling_type',
    place: 'project',
    input: pick('single_family', 'two_family', 'townhouse'),
  },
  { key: 'distance_to_saltwater', place: 'project', input: num('ft') },
  { key: 'historic_designation', place: 'project', input: YES_NO },
  { key: 'fire_sprinklers', place: 'project', input: YES_NO },
  { key: 'adds_conditioned_space', place: 'project', input: YES_NO },
  { key: 'design_flood_elevation', place: 'project', input: num('ft') },
  { key: 'lowest_floor_elevation', place: 'project', input: num('ft') },
  { key: 'lowest_member_elevation', place: 'project', input: num('ft') },
  { key: 'glazing_replaced_prior_12_months', place: 'project', input: num('sq_ft') },
  { key: 'attic_present', place: 'project', input: YES_NO },
  { key: 'attic_area', place: 'project', input: num('sq_ft') },
  { key: 'attic_vent_area_existing', place: 'project', input: num('sq_in') },
  { key: 'attic_vent_area_new', place: 'project', input: num('sq_in') },
  {
    key: 'energy_compliance_path',
    place: 'project',
    input: pick('prescriptive', 'performance', 'eri'),
  },
  { key: 'duct_leakage_test', place: 'project', input: num('cfm') },
  { key: 'natural_draft_appliance_inside', place: 'project', input: YES_NO },
  {
    key: 'gas_piping',
    place: 'project',
    input: pick('none', 'black_iron', 'csst', 'csst_arc_resistant'),
  },
  { key: 'static_water_pressure', place: 'project', input: num('psi') },
  { key: 'closed_water_system', place: 'project', input: YES_NO },
  {
    key: 'water_pipe_material',
    place: 'project',
    input: pick('copper', 'cpvc', 'pex', 'galvanized', 'pvc'),
  },
  { key: 'building_drain_size', place: 'project', input: num('in') },
  { key: 'building_drain_slope', place: 'project', input: num('in') },
  { key: 'feeder_supplied', place: 'project', input: YES_NO },
  {
    key: 'emergency_disconnect',
    place: 'project',
    input: pick('none', 'outdoor_main_breaker', 'outdoor_disconnect_switch'),
  },
];

const PROJECT_BY_KEY: ReadonlyMap<string, CodeField> = new Map(
  PROJECT_CODE_FIELDS.map((f) => [f.key, f]),
);

/** Whether a value fits a field's input; null (cleared) always fits. */
export function codeValueFits(field: CodeField, value: unknown): boolean {
  if (value === null) return true;
  const input = field.input;
  if (input === undefined) return false;
  switch (input.kind) {
    case 'yes_no':
      return typeof value === 'boolean';
    case 'number':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0 &&
        (!input.integer || Number.isInteger(value))
      );
    case 'text':
      return typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
    case 'select':
      return typeof value === 'string' && input.options.includes(value);
  }
}

/**
 * Checks a change to the project's code fields: every key a project field, every value fitting its input (null clears
 * it). Returns the first key that does not, or null when all fit.
 */
export function badProjectCodeField(changes: Readonly<Record<string, unknown>>): string | null {
  for (const [key, value] of Object.entries(changes)) {
    const field = PROJECT_BY_KEY.get(key);
    if (field === undefined || field.place !== 'project' || !codeValueFits(field, value))
      return key;
  }
  return null;
}
