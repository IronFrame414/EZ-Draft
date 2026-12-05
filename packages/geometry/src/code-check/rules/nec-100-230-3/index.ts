// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-632 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-100-230-3' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-100-230-3.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts and the wall-line and countertop readings in ./geometry.ts. NE2-083 is new in the 9th
// Edition and NE2-103 is a Checklist item there, so the slot registers its rules by edition (necRuleSets100230Part3),
// not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_100_230_3_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_100_230_3_META,
  NEC_100_230_3_NEED,
  NEC_100_230_3_NUMBERS,
  NEC_100_230_3_RULES,
  NINTH_EDITION_ONLY,
  NINTH_EDITION_REMINDER,
  NOT_CHECKED_IDS,
  necRuleSets100230Part3,
  necRules100230Part3,
} from './rules';
