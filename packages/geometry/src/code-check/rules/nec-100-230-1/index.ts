// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-630 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-100-230-1' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-100-230-1.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts and the panel's place and working space in ./panel.ts. NE2-005 and NE2-024 are new in the
// 9th Edition and NE2-001 to 005 are Florida (FBC-R, FBC-B) rules, so the slot registers its rules by edition and code
// (necRuleSets100230Part1), not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_100_230_1_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_100_230_1_META,
  NEC_100_230_1_NEED,
  NEC_100_230_1_NUMBERS,
  NEC_100_230_1_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  cordPath,
  necRuleSets100230Part1,
  necRules100230Part1,
} from './rules';
export { panelFrame } from './panel';
