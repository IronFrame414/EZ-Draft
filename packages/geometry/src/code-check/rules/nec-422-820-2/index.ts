// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the rule check functions kept in the geometry package. Made empty by
// EZD-2061; EZD-639 fills it. Reached as '@ezdraft/geometry/code-check/rules/nec-422-820-2' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/nec-422-820-2.ts; not exported from ../../index.ts, so no other ticket's file changes.
import type { CodeRule } from '../../engine';

export const RULES: readonly CodeRule[] = [];
