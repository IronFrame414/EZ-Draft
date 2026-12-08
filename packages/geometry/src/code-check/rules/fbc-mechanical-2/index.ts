// EZD-625 slot · Code rules: Mechanical (2 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-625 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-mechanical-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-mechanical-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-625: the rules are app-side (they read the app's model index); this folder holds the plan geometry they read
// (./geometry.ts), so RULES stays empty.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];

export {
  cabinetsOver,
  doorSwingSector,
  lowestCabinetOver,
  outlineGap,
  pointToSwing,
  rectOutline,
  upperBoxFootprintsOver,
  type CabinetOver,
  type SwingSector,
} from './geometry';
