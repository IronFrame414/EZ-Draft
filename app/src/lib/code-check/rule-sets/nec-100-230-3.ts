// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4) (code: NEC; part: Art. 100-230 (3 of 4)). Made empty by EZD-2061; EZD-632
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-100-230-3/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-100-230-3.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-632: NE2-083 is new in the 9th Edition (section_now "none in 2020") and NE2-103 is a Checklist item there, so the
// rules differ by edition and the slot returns the geometry package's own sets (slot.ts: "A slot whose rules differ by
// edition returns its own sets instead").
import { necRuleSets100230Part3 } from '@ezdraft/geometry/code-check/rules/nec-100-230-3';
import { defineRuleSetSlot } from './slot';

export const slot = defineRuleSetSlot({
  ticket: 'EZD-632',
  code: 'NEC',
  part: 'Art. 100-230 (3 of 4)',
  ruleSets: (editions) => necRuleSets100230Part3(editions),
});
