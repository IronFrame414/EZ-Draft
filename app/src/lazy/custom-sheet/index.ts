// EZD-3082 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row X1 "Custom: the current layer
// combination; printed dark: all visible layers"; "Generated views > Layers" "one custom sheet that uses the current
// combination"; AC-EZD-3082-1 to -4; vault/build/assumptions/EZD-3082.md): the X-1 Custom sheet, a lazy module loaded
// by import() from the sheet worker (workers/sheet-job.ts runSheetJob) and the PDF export job only when the set has X-1,
// so both print the same list (R7). The plan draws every object as the Plan does (every status, whatever view the
// viewport names), with the device symbols (editor/ceiling/detail-marks.ts) but never a height note, the hosted
// cabinets (EZD-3039), valves and detail callouts, the shown devices at one spot stacked as on E-1 (EZD-3085); then it
// prints through the custom row of the EZD-3074 layer table (sheet-layers.ts): only the given layers, all of them dark.
// The layers are the set's saved combination (customSheetLayers), never the layer eyes of whoever draws or exports it.
import {
  buildDrawingList,
  cabinetPlanItems,
  customSheetLayers,
  sheetLayerDrawing,
  sheetShowsObject,
  SHEET_ANNOTATION_SCALE,
  valvePlanItems,
  type DrawingList,
  type ModelLayer,
  type SheetSvg,
  type StoredObject,
} from '@ezdraft/geometry';
import { detailCalloutPlanItems } from '@ezdraft/geometry/detail';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import { SHEET_LABEL_PT, drawInArea, readInput, viewObjects } from '../../workers/sheet-job';

// The plan of one X-1 viewport (its floor) with `layers` shown, all dark.
export function customViewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  layers: readonly ModelLayer[],
): DrawingList {
  const shown = viewObjects(objects);
  const list = buildDrawingList(
    { objects: shown },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    {
      // Spec "Every sheet carries" (EZD-3085): the devices X-1 shows are stacked 10" apart with leaders, and the sheet
      // then prints the stacked-symbols note.
      stackSymbols: sheetShowsObject('custom', layers),
      extraItems: (onFloor, _lvl, pt) => [
        ...detailCalloutPlanItems(
          onFloor,
          (id) => shown.find((o) => o.type === 'detail' && o.id.toLowerCase() === id.toLowerCase())?.data,
          SHEET_ANNOTATION_SCALE,
        ),
        ...valvePlanItems(onFloor, SHEET_ANNOTATION_SCALE),
        // AC-EZD-3082-4: X-1 prints no mounting height.
        ...existingDetailItems(onFloor, pt, { heightNotes: false }),
        ...cabinetPlanItems(onFloor, level, shown),
      ],
    },
  );
  return sheetLayerDrawing(list, 'custom', objects, layers);
}

// One X-1 viewport's sheet SVG (a `custom` sheet job input), with its print marks; no saved layers draws all ten.
export function customSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, fit, area, customLayers } = readInput(input);
  return drawInArea(
    customViewportDrawingList(objects, level, customSheetLayers(customLayers)),
    scale,
    area,
    undefined,
    fit,
  );
}
