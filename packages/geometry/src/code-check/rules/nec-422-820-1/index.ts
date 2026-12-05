// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-638 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-422-820-1' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-422-820-1.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. NE4-030, NE4-055 and NE4-062 are new in the 9th Edition (2023 NEC), so the slot registers
// its rules by edition (necRuleSets422820Part1), not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_422_820_1_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_422_820_1_META,
  NEC_422_820_1_NEED,
  NEC_422_820_1_NUMBERS,
  NEC_422_820_1_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  applianceBay,
  necRuleSets422820Part1,
  necRules422820Part1,
  nonMotorMaxBreaker,
} from './rules';
