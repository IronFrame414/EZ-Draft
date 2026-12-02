// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2) (code: NEC; part: Art. 422-820 (2 of 2)). Made empty by EZD-2061; EZD-639
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-422-820-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-422-820-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/nec-422-820-2';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-639',
  code: 'NEC',
  part: 'Art. 422-820 (2 of 2)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
