// EZD-814 (AC-EZD-814-1 "A library detail copied into a job and edited leaves the library copy unchanged."; S10 Tab:
// Library "copy a saved detail into the job. Copy is edited in place; the library version does not change."; S10
// Decision 9; S15h Detail row "Editing a library detail does not change copies already placed in projects.";
// vault/build/assumptions/EZD-814.md Settled "Library copy", "Save to company library"): the pure moves between a
// project detail (a `detail` model object) and a company library detail (a public.detail row).
// - A copy is a new project detail: a deep copy of the library row's content, with the next project number,
//   librarySourceId naming the row and start `copy` (badge "Library copy"). Not placed: the default sheet, no placement.
//   Nothing is shared with the library row, so editing the copy never changes it.
// - A library row is the open detail without its placement, underlay or extrusions (Settled "Save to company library"),
//   on the default sheet, with no library link, numbered 1 (a library row has no project number).
// Pure; no React.
import {
  DEFAULT_DETAIL_SHEET,
  detailDataSchema,
  type DetailData,
  type DetailScale,
} from '@ezdraft/geometry';

/** A company library detail's stored content, parsed; null when it is not a detail the schema accepts. */
export function parseLibraryData(data: unknown): DetailData | null {
  const parsed = detailDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** The library row's content for `d`: no placement, underlay, extrusions or library link; sheet and number reset. */
export function libraryDataOf(d: DetailData): DetailData {
  return {
    ...structuredClone(d),
    number: 1,
    sheet: DEFAULT_DETAIL_SHEET,
    librarySourceId: null,
    placement: null,
    underlay: null,
    extrusions: [],
  };
}

/**
 * The project detail copied from library row `libraryId` (its parsed content `source`): a deep copy numbered `number`,
 * start `copy`, librarySourceId = `libraryId`, unplaced. `title` and `scale`, when given, replace the library's.
 */
export function copyOfLibraryDetail(o: {
  libraryId: string;
  source: DetailData;
  number: number;
  title?: string;
  scale?: DetailScale;
}): DetailData {
  const copy = structuredClone(o.source);
  return {
    ...copy,
    number: o.number,
    title: o.title ?? copy.title,
    scale: o.scale ?? copy.scale,
    sheet: DEFAULT_DETAIL_SHEET,
    start: 'copy',
    librarySourceId: o.libraryId,
    placement: null,
    underlay: null,
    extrusions: [],
  };
}
