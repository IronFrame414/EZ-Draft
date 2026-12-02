// EZD-628 slot · Code rules: Plumbing (2 of 3) (code: Plumbing; part: (2 of 3)). Made empty by EZD-2061; EZD-628
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-plumbing-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-plumbing-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-plumbing-2';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-628',
  code: 'Plumbing',
  part: '(2 of 3)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
