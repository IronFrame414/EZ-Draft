// EZD-2061: the shape of a code rule ticket's field slot: the code fields its rules read (appended to CODE_FIELDS)
// and the fields each of its Automatic rules reads (appended to AUTOMATIC_RULE_READS), both in ../needs-fields.ts.
import type { CodeField } from '../project-fields';

export type FieldSlot = {
  ticket: string;
  fields: readonly CodeField[];
  reads: Readonly<Record<string, readonly string[]>>;
};
