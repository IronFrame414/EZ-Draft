// EZD-636 slot · Code rules: NEC Art. 240-410 (3 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-636 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-240-410-3' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-240-410-3.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts and the model readings they share in ./nec.ts. NE3-128 and NE3-147 are new in the 2023
// NEC, so the slot registers its rules by edition (necRuleSets240410Part3), not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_240_410_3_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_240_410_3_NEED,
  NEC_240_410_3_NUMBERS,
  NEC_240_410_3_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets240410Part3,
  necRules240410Part3,
} from './rules';
