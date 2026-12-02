// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4) (code: NEC; part: Art. 240-410 (1 of 4)). Made empty by EZD-2061; EZD-634
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-240-410-1/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-240-410-1.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/nec-240-410-1';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-634',
  code: 'NEC',
  part: 'Art. 240-410 (1 of 4)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
