// EZD-626 slot · Code rules: Fuel gas (1 of 1): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-626 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-fuel-gas' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-fuel-gas.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-626: the rules are app-side (they read the app's model index); this folder holds the plan geometry they read
// (./geometry.ts), so RULES stays empty.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];

export { inDoorSwing, pointToOutline, pointToUnit, readListedClearances, type ListedClearances } from './geometry';
