// EZD-617 slot · Code rules: Florida Residential Ch. 3 (4 of 4) (code: Florida Residential; part: Ch. 3 (4 of 4)). Made empty by EZD-2061; EZD-617
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/fbc-residential-ch3-4/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/fbc-residential-ch3-4.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-617: the rules R3-113 to R3-150 are app-side (../fbc-residential-ch3d-rules.ts, built on EZD-611b's and 616's
// helpers). R3-123 and R3-150 have no 8th Edition section, so the sets are made per edition there, leaving them out of
// the 8th.
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/fbc-residential-ch3-4';
import { fbcResidentialCh3dRuleSets } from '../fbc-residential-ch3d-rules';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-617',
  code: 'Florida Residential',
  part: 'Ch. 3 (4 of 4)',
  ruleSets: (editions) => [...slotRuleSets(editions, GEOMETRY_RULES), ...fbcResidentialCh3dRuleSets(editions)],
});
