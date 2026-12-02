// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-637 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-240-410-4' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-240-410-4.ts; not exported from ../../index.ts, so no other ticket's file changes.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];
