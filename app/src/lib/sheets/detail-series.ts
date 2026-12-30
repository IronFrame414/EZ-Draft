// EZD-810 (vault/build/assumptions/EZD-810.md Settled "Placement; Sheet select": "one that does not fit starts
// A5.1"): the details sheet series of the permit set. Kept apart from detail-sheet.ts (the drawing) so the Sheets
// screen and the sheets read add the continuation sheets without the detail drawing code.
import type { SheetSetKind } from '@ezdraft/geometry';
import type { Sheet } from './sheet-set';

/** S10 Sheet select "Default A5.0"; S13 Decision 1: A5.0 Details. */
// EZD-3075a: A-4 Details, continued on A-4.1, A-4.2 ...
export const DETAILS_SHEET = 'A-4';
const CONTINUATION = /^A-4\.([1-9]\d*)$/;
export const DETAILS_SHEET_TITLE = 'Details';

/** Whether a sheet is one of A-4's continuation sheets (A-4.1 ...). */
export const isDetailsContinuation = (number: string): boolean => CONTINUATION.test(number);

/** The sheets the placed details name, from stored objects (type `detail`, data.placement.sheet). */
export function placedDetailSheets(objects: Iterable<{ type: string; data: unknown }>): string[] {
  const out = new Set<string>();
  for (const o of objects) {
    if (o.type !== 'detail') continue;
    const sheet = (o.data as { placement?: { sheet?: unknown } | null } | null)?.placement?.sheet;
    if (typeof sheet === 'string') out.add(sheet);
  }
  return [...out].sort();
}

/** The detail sheets of the series a set uses: A5.0's continuations up to the highest any placed detail names. */
export function detailSeriesSheets(placedSheets: Iterable<string>): number {
  let max = 0;
  for (const s of placedSheets) {
    const m = CONTINUATION.exec(s);
    if (m !== null) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/**
 * The permit set's sheets with one continuation sheet (A5.1, A5.2 ...) after A5.0 for each further sheet the placed
 * details use. Continuations already in `sheets` are dropped first, so the result is the same however often it is
 * applied. The client set is left as it is.
 */
export function withDetailSheets(
  sheets: readonly Sheet[],
  kind: SheetSetKind,
  placedSheets: Iterable<string>,
): Sheet[] {
  if (kind !== 'permit') return [...sheets];
  const more = detailSeriesSheets(placedSheets);
  const out: Sheet[] = [];
  for (const s of sheets) {
    if (CONTINUATION.test(s.number)) continue;
    out.push(s);
    if (s.number !== DETAILS_SHEET) continue;
    for (let n = 1; n <= more; n++) out.push({ ...s, number: `${DETAILS_SHEET}.${n}`, title: DETAILS_SHEET_TITLE, viewports: [] });
  }
  return out;
}
