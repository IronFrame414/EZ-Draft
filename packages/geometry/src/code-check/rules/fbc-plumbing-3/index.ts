// EZD-629 slot · Code rules: Plumbing (3 of 3): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-629 fills it. Reached as '@ezdraft/geometry/code-check/rules/fbc-plumbing-3' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/fbc-plumbing-3.ts; not exported from ../../index.ts, so no other ticket's file changes.
// EZD-629: the rules are app-side, as EZD-628's; this slot holds only the plan geometry and code tables they read
// (./geometry.ts), and its RULES stay empty.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];
export * from './geometry';
