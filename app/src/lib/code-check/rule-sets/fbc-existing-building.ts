// EZD-618 slot · Code rules: Existing Building (1 of 1) (code: Existing Building; part: (1 of 1)). Made empty by EZD-2061; EZD-618
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-existing-building/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-existing-building.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-existing-building';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-618',
  code: 'Existing Building',
  part: '(1 of 1)',
  ruleSets: (editions) => slotRuleSets(editions, GEOMETRY_RULES),
});
