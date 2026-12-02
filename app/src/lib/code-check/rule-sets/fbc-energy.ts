// EZD-623 slot · Code rules: Energy Conservation (1 of 1) (code: Energy Conservation; part: (1 of 1)). Made empty by EZD-2061; EZD-623
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-energy/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-energy.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-energy';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-623',
  code: 'Energy Conservation',
  part: '(1 of 1)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
