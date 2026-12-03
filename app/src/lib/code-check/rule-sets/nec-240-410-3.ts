// EZD-636 slot · Code rules: NEC Art. 240-410 (3 of 4) (code: NEC; part: Art. 240-410 (3 of 4)). Made empty by EZD-2061; EZD-636
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-240-410-3/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-240-410-3.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-636: NE3-128 and NE3-147 are new in the 2023 NEC, so the rules differ by edition and the slot returns the
// geometry package's own sets (slot.ts: "A slot whose rules differ by edition returns its own sets instead").
import { necRuleSets240410Part3 } from '@ezdraft/geometry/code-check/rules/nec-240-410-3';
import { defineRuleSetSlot } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-636',
  code: 'NEC',
  part: 'Art. 240-410 (3 of 4)',
  ruleSets: (editions) => necRuleSets240410Part3(editions),
});
