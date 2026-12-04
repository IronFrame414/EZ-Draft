// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4) (code: NEC; part: Art. 100-230 (1 of 4)). Made empty by EZD-2061; EZD-630
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-100-230-1/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-100-230-1.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-630: NE2-005 and NE2-024 are new in the 9th Edition and NE2-001 to 005 are Florida rules (FBC-R, FBC-B), so the
// rules differ by edition and the slot returns the geometry package's own sets (slot.ts: "A slot whose rules differ by
// edition returns its own sets instead").
import { necRuleSets100230Part1 } from '@ezdraft/geometry/code-check/rules/nec-100-230-1';
import { defineRuleSetSlot } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-630',
  code: 'NEC',
  part: 'Art. 100-230 (1 of 4)',
  ruleSets: (editions) => necRuleSets100230Part1(editions),
});
