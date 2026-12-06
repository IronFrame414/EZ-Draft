// EZD-738 (Q-0763 "P1.0 fixture layout"; R-012 section 6 recommendation 1 "fixture locations (new, moved, existing) on
// the proposed plan"; vault/build/assumptions/EZD-738.md Settled "Which sheets"; AC-EZD-738-1; 11 rule 7): the
// plumbing layout drawn on P1.0 (and P2.0 ... for further floors), a lazy module loaded by import() from the sheet
// worker (workers/sheet-job.ts runSheetJob) and the PDF export job only when a set has a plumbing layout sheet, so
// both print the same list (R7). A plan viewport on a plumbing layout sheet draws the floor plan of its view with each
// fixture's supply and drain locations (EZD-729, the plan's Plumbing layer diamonds).
import {
  buildDrawingList,
  plumbingLocationItems,
  SHEET_ANNOTATION_SCALE,
  valvePlanItems,
  type DrawingList,
  type FixtureObject,
  type SheetSvg,
  type SheetView,
  type StoredObject,
} from '@ezdraft/geometry';
import { SHEET_LABEL_PT, drawInArea, readInput, viewObjects } from '../../workers/sheet-job';

// The plumbing layout of one viewport (its floor, its view).
export function plumbingViewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  view?: SheetView,
): DrawingList {
  return buildDrawingList(
    { objects: viewObjects(objects, view) },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    {
      // EZD-662: and the valves.
      extraItems: (onFloor) => [
        ...onFloor.flatMap((o) => (o.type === 'fixture' ? plumbingLocationItems(o as FixtureObject) : [])),
        ...valvePlanItems(onFloor, SHEET_ANNOTATION_SCALE),
      ],
    },
  );
}

// One plumbing viewport's sheet SVG (a `plumbing` sheet job input), with its print marks.
export function plumbingSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, area, view } = readInput(input);
  return drawInArea(plumbingViewportDrawingList(objects, level, view), scale, area);
}
