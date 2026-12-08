// EZD-2063: every not-checked list, EZD-611b's first, then one per rule set slot in the order of ../rule-sets/index.ts
// (so the ids stay in catalog order). Complete when made: a rule ticket fills its own ./<slot>.ts and never edits this
// list or ../not-checked.ts. Imports no rules (the results panel loads only these lists, EZD-611b).
import { NOT_CHECKED as fbcResidentialCh3 } from './fbc-residential-ch3';
import { NOT_CHECKED as fbcResidentialCh3_2 } from './fbc-residential-ch3-2';
import { NOT_CHECKED as fbcResidentialCh33 } from './fbc-residential-ch3-3';
import { NOT_CHECKED as fbcResidentialCh34 } from './fbc-residential-ch3-4';
import { NOT_CHECKED as fbcExistingBuilding } from './fbc-existing-building';
import { NOT_CHECKED as fbcConstruction1 } from './fbc-construction-1';
import { NOT_CHECKED as fbcConstruction2 } from './fbc-construction-2';
import { NOT_CHECKED as fbcEnergy } from './fbc-energy';
import { NOT_CHECKED as fbcMechanical1 } from './fbc-mechanical-1';
import { NOT_CHECKED as fbcMechanical2 } from './fbc-mechanical-2';
import { NOT_CHECKED as fbcFuelGas } from './fbc-fuel-gas';
import { NOT_CHECKED as fbcPlumbing2 } from './fbc-plumbing-2';
import { NOT_CHECKED as fbcPlumbing3 } from './fbc-plumbing-3';
import { NOT_CHECKED as nec1002301 } from './nec-100-230-1';
import { NOT_CHECKED as nec1002302 } from './nec-100-230-2';
import { NOT_CHECKED as nec1002303 } from './nec-100-230-3';
import { NOT_CHECKED as nec1002304 } from './nec-100-230-4';
import { NOT_CHECKED as nec2404101 } from './nec-240-410-1';
import { NOT_CHECKED as nec2404102 } from './nec-240-410-2';
import { NOT_CHECKED as nec2404103 } from './nec-240-410-3';
import { NOT_CHECKED as nec2404104 } from './nec-240-410-4';
import { NOT_CHECKED as nec4228201 } from './nec-422-820-1';
import { NOT_CHECKED as nec4228202 } from './nec-422-820-2';
// EZD-2034: the company rules (none is left unchecked).
import { NOT_CHECKED as companyRules } from './company-rules';
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED_SLOTS: readonly NotCheckedSlot[] = [
  fbcResidentialCh3,
  fbcResidentialCh3_2,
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
  companyRules,
];
