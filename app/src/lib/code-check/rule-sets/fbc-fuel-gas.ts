// EZD-626 slot · Code rules: Fuel gas (1 of 1) (code: Fuel gas; part: (1 of 1)). Made empty by EZD-2061; EZD-626
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-fuel-gas/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-fuel-gas.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-fuel-gas';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-626',
  code: 'Fuel gas',
  part: '(1 of 1)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
