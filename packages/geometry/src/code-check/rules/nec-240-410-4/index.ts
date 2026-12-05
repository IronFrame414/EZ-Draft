// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-637 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-240-410-4' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-240-410-4.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. NE3-160 and NE3-197 are new in the 2023 NEC, so the slot registers its rules by edition
// (necRuleSets240410Part4), not one list for both.
import type { CodeRule } from '../../engine';
import { NEC_240_410_4_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  NEC_240_410_4_META,
  NEC_240_410_4_NEED,
  NEC_240_410_4_NUMBERS,
  NEC_240_410_4_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  feederCircuit,
  necRuleSets240410Part4,
  necRules240410Part4,
} from './rules';
