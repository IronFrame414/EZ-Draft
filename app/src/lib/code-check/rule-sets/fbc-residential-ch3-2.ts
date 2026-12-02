// EZD-611c slot · Code rules: Florida Residential Ch. 3 (2 of 4) (code: Florida Residential; part: Ch. 3 (2 of 4)).
// EZD-611c merged before EZD-2061, so its rules (R3-046 to R3-078, ../fbc-residential-ch3b-rules.ts, unchanged) are
// registered through this slot instead of a line of their own in ../registry.ts.
import { fbcResidentialCh3bRuleSets } from '../fbc-residential-ch3b-rules';
import { defineRuleSetSlot } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-611c',
  code: 'Florida Residential',
  part: 'Ch. 3 (2 of 4)',
  ruleSets: (editions) => fbcResidentialCh3bRuleSets(editions),
});
