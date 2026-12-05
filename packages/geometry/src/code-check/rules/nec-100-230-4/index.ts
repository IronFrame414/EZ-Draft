// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-633 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-100-230-4' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-100-230-4.ts; not exported from ../../index.ts, so no other ticket's file changes.
// The rules are in ./rules.ts. NE2-118, 131, 142 and 143 are new in the 9th Edition, so the slot registers its rules by
// edition (necRuleSets100230Part4), not one list for both. NE2-127, 128 and 157 read the load calculation and are built
// app-side with nec100230Part4Rule (APP_RULE_IDS); RULES below holds the others.
import type { CodeRule } from '../../engine';
import { NEC_100_230_4_RULES as ALL } from './rules';

export const RULES: readonly CodeRule[] = ALL;
export {
  APP_RULE_IDS,
  NEC_100_230_4_META,
  NEC_100_230_4_NEED,
  NEC_100_230_4_NUMBERS,
  NEC_100_230_4_RULES,
  NINTH_EDITION_ONLY,
  NOT_CHECKED_IDS,
  conductorSize,
  isMainPanel,
  isSubpanel,
  missing4,
  nec100230Part4Rule,
  necRuleSets100230Part4,
  necRules100230Part4,
  panelInWork,
  serviceWork,
  type Nec4NeedKey,
} from './rules';
export { panelCalcForCheck } from './load-calc';
