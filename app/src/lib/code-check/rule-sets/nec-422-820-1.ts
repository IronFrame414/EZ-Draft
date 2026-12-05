// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2) (code: NEC; part: Art. 422-820 (1 of 2)). Made empty by EZD-2061; EZD-638
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-422-820-1/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-422-820-1.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-638: NE4-030, NE4-055 and NE4-062 are new in the 9th Edition, so the rules differ by edition and the slot returns
// the geometry package's own sets (slot.ts: "A slot whose rules differ by edition returns its own sets instead").
import { necRuleSets422820Part1 } from '@ezdraft/geometry/code-check/rules/nec-422-820-1';
import { defineRuleSetSlot } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-638',
  code: 'NEC',
  part: 'Art. 422-820 (1 of 2)',
  ruleSets: (editions) => necRuleSets422820Part1(editions),
});
