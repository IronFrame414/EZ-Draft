// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4) (code: NEC; part: Art. 100-230 (2 of 4)). Made empty by EZD-2061; EZD-631
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-100-230-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-100-230-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/nec-100-230-2';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-631',
  code: 'NEC',
  part: 'Art. 100-230 (2 of 4)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
