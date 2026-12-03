// EZD-622 slot · Code rules: Florida construction chapters (2 of 2) (code: Florida construction chapters; part: (2 of 2)). Made empty by EZD-2061; EZD-622
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-construction-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-construction-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-622: the rules RC-055 to RC-108 are app-side (../fbc-construction-2-rules.ts, built on EZD-611b's and EZD-621's
// helpers); the geometry package holds only the plan geometry they read.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-construction-2';
import { fbcConstruction2RuleSets } from '../fbc-construction-2-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-622',
  code: 'Florida construction chapters',
  part: '(2 of 2)',
  ruleSets: (editions) => [...slotRuleSets(editions, GEOMETRY_RULES), ...fbcConstruction2RuleSets(editions)],
});
