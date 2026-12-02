// EZD-2061: every code rule ticket's field slot, in ticket order. Complete when made: a rule ticket fills its own
// ./<slot>.ts and never edits this list or ../needs-fields.ts, which appends these after its own fields and reads.
import type { CodeField } from '../project-fields';
import { FIELDS as fbcResidentialCh33 } from './fbc-residential-ch3-3';
import { FIELDS as fbcResidentialCh34 } from './fbc-residential-ch3-4';
import { FIELDS as fbcExistingBuilding } from './fbc-existing-building';
import { FIELDS as fbcConstruction1 } from './fbc-construction-1';
import { FIELDS as fbcConstruction2 } from './fbc-construction-2';
import { FIELDS as fbcEnergy } from './fbc-energy';
import { FIELDS as fbcMechanical1 } from './fbc-mechanical-1';
import { FIELDS as fbcMechanical2 } from './fbc-mechanical-2';
import { FIELDS as fbcFuelGas } from './fbc-fuel-gas';
import { FIELDS as fbcPlumbing2 } from './fbc-plumbing-2';
import { FIELDS as fbcPlumbing3 } from './fbc-plumbing-3';
import { FIELDS as nec1002301 } from './nec-100-230-1';
import { FIELDS as nec1002302 } from './nec-100-230-2';
import { FIELDS as nec1002303 } from './nec-100-230-3';
import { FIELDS as nec1002304 } from './nec-100-230-4';
import { FIELDS as nec2404101 } from './nec-240-410-1';
import { FIELDS as nec2404102 } from './nec-240-410-2';
import { FIELDS as nec2404103 } from './nec-240-410-3';
import { FIELDS as nec2404104 } from './nec-240-410-4';
import { FIELDS as nec4228201 } from './nec-422-820-1';
import { FIELDS as nec4228202 } from './nec-422-820-2';
import type { FieldSlot } from './slot';

export const FIELD_SLOTS: readonly FieldSlot[] = [
  fbcResidentialCh33,
  fbcResidentialCh34,
  fbcExistingBuilding,
  fbcConstruction1,
  fbcConstruction2,
  fbcEnergy,
  fbcMechanical1,
  fbcMechanical2,
  fbcFuelGas,
  fbcPlumbing2,
  fbcPlumbing3,
  nec1002301,
  nec1002302,
  nec1002303,
  nec1002304,
  nec2404101,
  nec2404102,
  nec2404103,
  nec2404104,
  nec4228201,
  nec4228202,
];

/** The fields given, then every slot's fields; a field key declared twice throws (a slot never replaces a field). */
export function withSlotFields(
  own: readonly CodeField[],
  slots: readonly FieldSlot[] = FIELD_SLOTS,
): CodeField[] {
  const all = [...own, ...slots.flatMap((s) => s.fields)];
  const seen = new Set<string>();
  for (const f of all) {
    if (seen.has(f.key)) throw new Error(`code field ${f.key} is declared twice`);
    seen.add(f.key);
  }
  return all;
}

/** The reads given, joined with every slot's reads; a rule id given twice throws (a slot never replaces a read). */
export function withSlotReads(
  own: Readonly<Record<string, readonly string[]>>,
  slots: readonly FieldSlot[] = FIELD_SLOTS,
): Record<string, readonly string[]> {
  const all: Record<string, readonly string[]> = { ...own };
  for (const slot of slots) {
    for (const [ruleId, keys] of Object.entries(slot.reads)) {
      if (Object.hasOwn(all, ruleId)) throw new Error(`rule ${ruleId} reads are given twice (${slot.ticket})`);
      all[ruleId] = keys;
    }
  }
  return all;
}
