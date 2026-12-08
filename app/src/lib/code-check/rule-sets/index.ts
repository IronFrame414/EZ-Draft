// EZD-2061: every code rule ticket's rule set slot, in ticket order. Complete when made: a rule ticket fills its own
// slot file and never edits this list or ../registry.ts (rule-sets.test.ts checks every slot is listed once).
import { slot as fbcResidentialCh3_2 } from './fbc-residential-ch3-2';
import { slot as fbcResidentialCh33 } from './fbc-residential-ch3-3';
import { slot as fbcResidentialCh34 } from './fbc-residential-ch3-4';
import { slot as fbcExistingBuilding } from './fbc-existing-building';
import { slot as fbcConstruction1 } from './fbc-construction-1';
import { slot as fbcConstruction2 } from './fbc-construction-2';
import { slot as fbcEnergy } from './fbc-energy';
import { slot as fbcMechanical1 } from './fbc-mechanical-1';
import { slot as fbcMechanical2 } from './fbc-mechanical-2';
import { slot as fbcFuelGas } from './fbc-fuel-gas';
import { slot as fbcPlumbing2 } from './fbc-plumbing-2';
import { slot as fbcPlumbing3 } from './fbc-plumbing-3';
import { slot as nec1002301 } from './nec-100-230-1';
import { slot as nec1002302 } from './nec-100-230-2';
import { slot as nec1002303 } from './nec-100-230-3';
import { slot as nec1002304 } from './nec-100-230-4';
import { slot as nec2404101 } from './nec-240-410-1';
import { slot as nec2404102 } from './nec-240-410-2';
import { slot as nec2404103 } from './nec-240-410-3';
import { slot as nec2404104 } from './nec-240-410-4';
import { slot as nec4228201 } from './nec-422-820-1';
import { slot as nec4228202 } from './nec-422-820-2';
// EZD-2034: the company rules C-01 to C-10 (Q-0913).
import { slot as companyRules } from './company-rules';
import type { RuleSetSlot } from './slot';

export const RULE_SET_SLOTS: readonly RuleSetSlot[] = [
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
