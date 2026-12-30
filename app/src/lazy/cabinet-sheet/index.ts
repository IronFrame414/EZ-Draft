// EZD-3080 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row K1 "Cabinet plan: walls,
// openings, all cabinets; printed dark: cabinets, with codes"; audit "Sheets" table row "K1 cabinet plan ... New";
// AC-EZD-3080-1 to -3; vault/build/assumptions/EZD-3080.md): the K-1 Cabinet plan, a lazy module loaded by import()
// from the sheet worker (workers/sheet-job.ts runSheetJob) and the PDF export job only when the set has K-1, so both
// print the same list (R7). The plan prints through the cabinet row of the EZD-3074 layer table (sheet-layers.ts):
// walls, doors and windows in the gray pen; base, wall and tall cabinets (island and peninsula runs too) dark, drawn as
// the working plan draws them (EZD-3039 cabinetPlanItems: wall cabinets dashed, tall cabinets and appliance spaces with
// an X). Each cabinet prints its catalog code (B24, W3030, T2484, REF36 ...) as text inside its footprint, at the
// sheet's fixed label size, along its width and turned to read upright. Fixtures, devices, utility points and every
// other object are left off: no electrical, lighting or plumbing symbol.
import {
  buildDrawingList,
  cabinetPlanFootprint,
  cabinetPlanItems,
  isCabinetRunMember,
  measureTextPt,
  sheetLayerDrawing,
  DRAWING_FONTS,
  type CabinetRunMember,
  type DrawingItem,
  type DrawingLayer,
  type DrawingList,
  type ModelObject,
  type SheetSvg,
  type SheetView,
  type StoredObject,
} from '@ezdraft/geometry';
import { SHEET_LABEL_PT, drawInArea, readInput, viewObjects } from '../../workers/sheet-job';

/** The object types K-1 draws besides the cabinets: the floor, the walls and their openings. */
const DRAWN_TYPES: ReadonlySet<string> = new Set(['floor', 'wall', 'opening']);

/**
 * How far out from its back a base, tall or appliance cabinet's code sits, as a share of its depth. A wall cabinet's
 * code sits at its own centre (half its 12" depth); the cabinet under it puts its code toward its front so the two
 * do not print over each other (vault/build/assumptions/EZD-3080.md).
 */
export const K1_LOWER_CODE_DEPTH = 0.75;

const lower = (s: string) => s.toLowerCase();

// The text's angle along the cabinet's width, turned to read upright: in (-90, 90].
function uprightDeg(dx: number, dy: number): number {
  let a = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (a > 90 + 1e-9) a -= 180;
  else if (a <= -90 + 1e-9) a += 180;
  return Math.abs(a) < 1e-9 ? 0 : a;
}

/** The code text of each cabinet on `level` that has one, inside its plan footprint. */
export function cabinetCodeItems(
  onFloor: readonly ModelObject[],
  level: string,
  model: readonly ModelObject[],
  textPt: number,
): DrawingItem[] {
  const items: DrawingItem[] = [];
  for (const o of onFloor) {
    if (!isCabinetRunMember(o) || lower(o.data.level) !== lower(level)) continue;
    const code = codeOf(o);
    if (code === '') continue;
    const f = cabinetPlanFootprint(o, model);
    if (f === null) continue;
    const [b0, b1, f1, f0] = f;
    const share = o.type === 'cabinet_box' && o.data.attributes.boxType === 'wall' ? 0.5 : K1_LOWER_CODE_DEPTH;
    const backMid = { x: (b0.x + b1.x) / 2, y: (b0.y + b1.y) / 2 };
    const frontMid = { x: (f0.x + f1.x) / 2, y: (f0.y + f1.y) / 2 };
    items.push({
      kind: 'text',
      layer: o.data.status as DrawingLayer,
      objectId: o.id,
      text: code,
      font: 'dm-mono-400',
      sizePt: textPt,
      widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], code, textPt),
      at: { x: backMid.x + (frontMid.x - backMid.x) * share, y: backMid.y + (frontMid.y - backMid.y) * share },
      rotationDeg: uprightDeg(b1.x - b0.x, b1.y - b0.y),
      align: 'center',
    });
  }
  return items;
}

function codeOf(o: CabinetRunMember): string {
  const code = (o.data.attributes as { code?: unknown }).code;
  return typeof code === 'string' ? code.trim() : '';
}

// The cabinet plan of one viewport (its floor, its view), as K-1 prints it.
export function cabinetViewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  view?: SheetView,
): DrawingList {
  const viewed = viewObjects(objects, view);
  const drawn = viewed.filter((o) => DRAWN_TYPES.has(o.type));
  const list = buildDrawingList(
    { objects: drawn },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    {
      extraItems: (_onFloor, _lvl, pt) => {
        // The cabinets are not among the drawn objects, so read them from the view's objects on this floor.
        const cabinets = viewed.filter(isCabinetRunMember);
        return [...cabinetPlanItems(cabinets, level, viewed), ...cabinetCodeItems(cabinets, level, viewed, pt)];
      },
    },
  );
  return sheetLayerDrawing(list, 'cabinet_plan', objects);
}

// One K-1 viewport's sheet SVG (a `cabinet` sheet job input), with its print marks.
export function cabinetSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, area, view } = readInput(input);
  return drawInArea(cabinetViewportDrawingList(objects, level, view), scale, area);
}
