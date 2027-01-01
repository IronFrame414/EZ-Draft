// EZD-2227 (CLAUDE.md rule 11; 11 rule 7 "Load code on first use"; AC-EZD-2227-2): the reference snap index
// (geometry snap/reference-snap.ts) is made by the reference module (lazy/reference), which is the only code that
// draws a reference into the plan (load-reference.ts, ReferencePart.tsx), so the index's code stays out of the
// editor's first download. The plan controller asks here for a new index when a reference is first placed or a
// layer added; until the module has provided the maker there is no reference, so no index is wanted.
import type { ReferenceSnapIndex } from '@ezdraft/geometry';

let make: (() => ReferenceSnapIndex) | null = null;

/** Called by lazy/reference when it loads. */
export function provideReferenceIndex(maker: () => ReferenceSnapIndex): void {
  make = maker;
}

/** A new, empty index, or null before the reference module has loaded. */
export function newReferenceIndex(): ReferenceSnapIndex | null {
  return make === null ? null : make();
}
