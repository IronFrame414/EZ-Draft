// EZD-622 slot · Code rules: Florida construction chapters (2 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-622 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-construction-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-construction-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-622: the rules RC-055 to RC-108 are app-side (app/src/lib/code-check/fbc-construction-2-rules.ts, built on the
// helpers of EZD-611b and EZD-621); only the plan geometry they read lives here (./geometry.ts).
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];

export {
  BOUND_REACH_IN,
  accessOutline,
  cabinetMemberFootprints,
  convexOverlap,
  objectsUnderHatch,
  tubOrShowerOutline,
  tubsAndShowersAgainst,
} from './geometry';
