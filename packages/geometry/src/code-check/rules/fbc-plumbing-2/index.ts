// EZD-628 slot · Code rules: Plumbing (2 of 3): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-628 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-plumbing-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-plumbing-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-628: the rules are app-side (they read the app's model index, as EZD-625's do); this folder holds the plan
// geometry they read (./geometry.ts), so RULES stays empty.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];

export { distanceToOutline, insideOutline, planOutline } from './geometry';
