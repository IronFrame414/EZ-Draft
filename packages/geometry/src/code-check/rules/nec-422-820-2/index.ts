// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-639 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-422-820-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-422-820-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. NE4-064 is new in the 9th Edition (2023 NEC) and NE4-085, 121 to 123 are FBC-R, so the
// slot registers its rules by edition and code (necRuleSets422820Part2), not one list. NE4-121 to 123 (smoke alarms)
// are built by the app with nec422820Part2Rule, since they read EZD-617's R3-117 upgrade trigger.
import type { CodeRule } from '../../engine';
import { NEC_422_820_2_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  APP_RULE_IDS,
  AS_REMINDER,
  NEC_422_820_2_META,
  NEC_422_820_2_NEED,
  NEC_422_820_2_NUMBERS,
  NEC_422_820_2_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  alarmClearance,
  branchDropPercent,
  isHydromassageTub,
  missing2,
  nec422820Part2Rule,
  necRuleSets422820Part2,
  newEvChargerRooms,
  necRules422820Part2,
} from './rules';
export type { Nec422820Part2Spec } from './rules';
