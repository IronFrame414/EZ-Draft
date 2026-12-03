// EZD-624 slot · Code rules: Mechanical (1 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-624 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-mechanical-1' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-mechanical-1.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-624: the rules are app-side (they read the app's model index); this folder holds the plan geometry they read
// (./geometry.ts), so RULES stays empty.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];

export {
  WORKING_SPACE_IN,
  distanceToWall,
  roomClearances,
  studDepth,
  wallPieces,
  workingSpace,
  workingSpaceBlockers,
} from './geometry';
