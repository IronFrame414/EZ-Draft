// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4) (code: Florida Residential; part: Ch. 3 (3 of 4)). Made empty by EZD-2061; EZD-616
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-residential-ch3-3/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-residential-ch3-3.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-residential-ch3-3';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-616',
  code: 'Florida Residential',
  part: 'Ch. 3 (3 of 4)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
