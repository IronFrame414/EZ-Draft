// EZD-611a (09c Code check engine; R26 R34): the app's rule sets. Each code rule ticket (EZD-611b to EZD-639) adds its
// rule set for its code and edition to CODE_RULE_SETS; the engine itself (packages/geometry/src/code-check) never
// changes for a new code or edition. Browser and server.
import { createRuleRegistry, plumbingRuleSets1, type RuleRegistry, type RuleSet } from '@ezdraft/geometry';
import { bathClearanceRuleSets } from '@ezdraft/geometry/checks';
import { CODE_EDITIONS } from '../code-edition/editions';
import { ceilingRuleSets } from './ceiling-rules';
import { fbcResidentialCh3RuleSets } from './fbc-residential-ch3-rules';
import { fbcResidentialCh3bRuleSets } from './fbc-residential-ch3b-rules';

export const CODE_RULE_SETS: readonly RuleSet[] = [
  // EZD-228: the bath clearance check, company rules run on every edition (assumptions EZD-611a, EZD-228).
  ...bathClearanceRuleSets(CODE_EDITIONS),
  // EZD-612: the ceiling checks of EZD-514 and EZD-515 (fan clearance, keep-clear, off the ceiling).
  ...ceilingRuleSets(CODE_EDITIONS),
  // EZD-627: Florida Residential plumbing, P-001 to P-052.
  ...plumbingRuleSets1(CODE_EDITIONS),
  // EZD-611b: Florida Residential Ch. 3, R3-001 to R3-045.
  ...fbcResidentialCh3RuleSets(CODE_EDITIONS),
  // EZD-611c: Florida Residential Ch. 3, R3-046 to R3-078.
  ...fbcResidentialCh3bRuleSets(CODE_EDITIONS),
];

export function appRuleRegistry(sets: readonly RuleSet[] = CODE_RULE_SETS): RuleRegistry {
  return createRuleRegistry(sets);
}

// The rule ids a licensed person has marked verified, from code_rule rows (R19: verified_at set).
export function verifiedRuleIdsOf(rows: readonly { rule_id: string; verified_at: string | null }[]): Set<string> {
  return new Set(rows.filter((r) => r.verified_at !== null).map((r) => r.rule_id));
}
