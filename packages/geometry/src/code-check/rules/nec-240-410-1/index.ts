// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-634 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-240-410-1' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-240-410-1.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. No id of NE3-001 to NE3-056 is new in 2023, so one list serves both editions.
import type { CodeRule } from '../../engine';
import { NEC_240_410_1_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_240_410_1_META,
  NEC_240_410_1_NEED,
  NEC_240_410_1_NUMBERS,
  NEC_240_410_1_RULES,
  NOT_CHECKED_IDS,
  necRuleSets240410Part1,
} from './rules';
