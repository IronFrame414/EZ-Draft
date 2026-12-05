// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-631 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-100-230-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-100-230-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. NE2-051 is new in the 9th Edition (2023 NEC), so the slot registers its rules by edition
// (necRuleSets100230Part2), not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_100_230_2_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_100_230_2_META,
  NEC_100_230_2_NEED,
  NEC_100_230_2_NUMBERS,
  NEC_100_230_2_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  necRuleSets100230Part2,
  necRules100230Part2,
  reach,
} from './rules';
