// EZD-2227: in the editor the plan's reference snap index is provided by the reference module when it loads
// (lazy/reference/index.ts, editor/plan/reference-index-slot.ts), before any reference is drawn. Unit tests that draw
// a reference into a plan controller directly (addReferenceLayer, setReference) without that module get the same
// index here. editor/plan/reference-index-slot.test.ts checks the slot itself and the module's providing it.
import { createReferenceSnapIndex } from '@ezdraft/geometry';
import { provideReferenceIndex } from '../../src/editor/plan/reference-index-slot';

provideReferenceIndex(createReferenceSnapIndex);
