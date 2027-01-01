// EZD-738 (Q-0780 "v1 mechanical sheets show equipment, registers and duct runs (M1.0)"; Q-0763 "M1.0 equipment and
// duct layout"; AC-EZD-738-2; 11 rule 7, EZD-020 import boundaries): the mechanical layout drawn on M1.0 (and M2.0 ...
// for further floors), a lazy module because it is editor code. Loaded by import() from the sheet worker
// (workers/sheet-job.ts runSheetJob) and the PDF export job only when a set has a mechanical layout sheet, so both
// print the same list (R7). A plan viewport on a mechanical layout sheet draws the floor plan of its view with the
// air handlers, condensers and exhaust fans (outline and letters), the supply and return registers (EZD-731, EZD-512;
// editor/ceiling/detail-marks.ts) and the duct runs with their sizes (EZD-743; editor/mechanical/duct-drawing.ts).
import {
  buildDrawingList,
  type DrawingList,
  type SheetSvg,
  type SheetView,
  type StoredObject,
} from '@ezdraft/geometry';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import { ductRunItems } from '../../editor/mechanical/duct-drawing';
import { SHEET_LABEL_PT, drawInArea, readInput, viewObjects } from '../../workers/sheet-job';

// The mechanical layout of one viewport (its floor, its view).
export function mechanicalViewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  view?: SheetView,
): DrawingList {
  return buildDrawingList(
    { objects: viewObjects(objects, view) },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    {
      extraItems: (onFloor, lvl, pt) => [
        ...existingDetailItems(
          onFloor.filter((o) => o.type === 'hvac'),
          pt,
          // EZD-3086: no mounting height prints on a plan sheet.
          { heightNotes: false },
        ),
        ...ductRunItems(onFloor, lvl, pt),
      ],
    },
  );
}

// One mechanical viewport's sheet SVG (a `mechanical` sheet job input), with its print marks.
export function mechanicalSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, area, view } = readInput(input);
  return drawInArea(mechanicalViewportDrawingList(objects, level, view), scale, area);
}
