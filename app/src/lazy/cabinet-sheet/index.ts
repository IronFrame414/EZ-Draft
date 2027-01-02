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
  cabinetsOnWall,
  objectNumber,
  ROOM_LABEL_LETTER_SPACING_EM,
  cabinetPlanItems,
  isCabinetRunMember,
  measureTextPt,
  sheetLayerDrawing,
  DRAWING_FONTS,
  type CabinetRunMember,
  type DrawingItem,
  type DrawingLayer,
  type DrawingList,
  type DeviceRunSide,
  type ModelObject,
  type SheetArea,
  type SheetSvg,
  type SheetView,
  type StoredObject,
} from '@ezdraft/geometry';
import {
  ELEVATION_TITLE_DROP_IN,
  elevationDimensions,
  elevationFaces,
  faceCabinets,
  runSideElevation,
  runSideFaces,
  wallFaceElevation,
  type ElevationDimension,
  type ElevationDimensionKind,
} from '@ezdraft/geometry/elevations';
import { elevationCells } from '../../lib/sheets/elevation-sheet';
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
    const share =
      o.type === 'cabinet_box' && o.data.attributes.boxType === 'wall' ? 0.5 : K1_LOWER_CODE_DEPTH;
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
      at: {
        x: backMid.x + (frontMid.x - backMid.x) * share,
        y: backMid.y + (frontMid.y - backMid.y) * share,
      },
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
        return [
          ...cabinetPlanItems(cabinets, level, viewed),
          ...cabinetCodeItems(cabinets, level, viewed, pt),
        ];
      },
    },
  );
  return sheetLayerDrawing(list, 'cabinet_plan', objects);
}

// One K-1 viewport's sheet SVG (a `cabinet` sheet job input), with its print marks. EZD-3081: a K-2 elevation
// viewport (a `cabinet` input with `elevation` set) draws the cabinet elevations, each in its own cell.
export function cabinetSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, fit, area, view, elevation } = readInput(input);
  if (elevation !== undefined) {
    const svgs = cabinetElevationViewportLists(objects, level, view, area, scale).map((c) =>
      drawInArea(c.list, scale, c.area),
    );
    return {
      markup: svgs.map((s) => s.markup).join(''),
      shown: [...new Set(svgs.flatMap((s) => s.shown))].sort(),
    };
  }
  return drawInArea(cabinetViewportDrawingList(objects, level, view), scale, area, undefined, fit);
}

// EZD-3081 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row K2 "Cabinet elevations: every
// wall with cabinets; printed dark: cabinets, with height dimensions"; "Scale and paper" "Elevations use 1/2\" = 1'-0\"
// by default"; audit decision "Spec Q9" "Every side of an island or peninsula run gets its own elevation ... on the
// cabinet elevations sheet ... A peninsula's attached end has no elevation"; AC-EZD-3081-1 to -4;
// vault/build/assumptions/EZD-3081.md): K-2 Cabinet elevations. One elevation per wall face that hosts a cabinet (walls
// in model order, the left face before the right), then one per side of each island or peninsula run (faces.ts
// runSideFaces: front, back, left end, right end; never a peninsula's attached end). A wall face draws the Elevation
// tab's drawing (EZD-3044 wallFaceElevation, EZD-3045 faceCabinets) with the EZD-3047 cabinet height dimensions; a
// run side draws EZD-3053 runSideElevation with its base and counter heights. The wall outline, openings and ceiling
// print in the gray pen; cabinets, counters, the height dimensions and the title dark. Devices, the wall height and the
// overall length are left off. Laid out as A-3 lays out its elevations (lib/sheets/elevation-sheet.ts elevationCells):
// one cell each in a near-square grid of the viewport's area, each at the viewport's scale.

/** One K-2 elevation: a wall face that hosts a cabinet, or one side of an island or peninsula run. */
export type CabinetElevationSubject =
  | { kind: 'wall'; wallId: string; side: 'left' | 'right' }
  | { kind: 'run'; runId: string; side: DeviceRunSide };

/** The dimensions a K-2 elevation prints: the cabinet heights of the spec's Dimensions list. */
export const K2_DIMENSION_KINDS: ReadonlySet<ElevationDimensionKind> =
  new Set<ElevationDimensionKind>([
    'base_cabinet_height',
    'counter_height',
    'wall_cabinet_height',
    'wall_cabinet_top',
  ]);

/** 1/2" = 1'-0" (spec "Scale and paper"), paper inches per model inch: the scale when the viewport gives none. */
const K2_DEFAULT_SCALE = 0.5 / 12;

// Wording for Josh (vault/build/assumptions/EZD-3081.md). English only, like everything printed on a sheet.
const SIDE_TITLE: Readonly<Record<DeviceRunSide, string>> = {
  front: 'FRONT',
  back: 'BACK',
  left: 'LEFT END',
  right: 'RIGHT END',
};

/** K-2's elevations of `level`, in sheet order. */
export function cabinetElevationSubjects(
  objects: readonly ModelObject[],
  level: string,
): CabinetElevationSubject[] {
  const out: CabinetElevationSubject[] = [];
  for (const o of objects) {
    if (o.type !== 'wall' || lower(o.data.level) !== lower(level)) continue;
    for (const side of ['left', 'right'] as const) {
      const hosted = cabinetsOnWall(objects, o.id, side).some(
        (c) => lower(c.cabinet.data.level) === lower(level),
      );
      if (hosted) out.push({ kind: 'wall', wallId: o.id, side });
    }
  }
  for (const f of runSideFaces(objects, level))
    out.push({ kind: 'run', runId: f.runId, side: f.side });
  return out;
}

/** An elevation's title: "WALL 3 · KITCHEN" (its wall's number and the room it faces), or "ISLAND · FRONT". */
export function cabinetElevationTitle(
  subject: CabinetElevationSubject,
  objects: readonly ModelObject[],
): string {
  if (subject.kind === 'run') {
    const run = objects.find(
      (o) => o.type === 'cabinet_run' && lower(o.id) === lower(subject.runId),
    );
    const name = run?.type === 'cabinet_run' ? run.data.attributes.name.trim() : '';
    return `${(name === '' ? 'Run' : name).toUpperCase()} · ${SIDE_TITLE[subject.side]}`;
  }
  const wall = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(subject.wallId));
  const n = wall === undefined ? null : objectNumber(wall);
  const level = wall?.type === 'wall' ? wall.data.level : '';
  const face = elevationFaces(objects, level).find(
    (f) => f.side === subject.side && lower(f.wallId) === lower(subject.wallId),
  );
  const wallText = n === null ? 'NEW WALL' : `WALL ${n}`;
  return face === undefined ? wallText : `${wallText} · ${face.roomName.toUpperCase()}`;
}

const gray = (items: readonly DrawingItem[]): DrawingItem[] =>
  items.map((i) => ({ ...i, pen: 'gray' as const }));

// The title under the floor line, centred, as A-3 prints "ELEVATION A" (wall-elevation.ts).
function titleItem(text: string, objectId: string, x: number): DrawingItem {
  const sizePt = SHEET_LABEL_PT;
  const letterSpacingPt = sizePt * ROOM_LABEL_LETTER_SPACING_EM;
  return {
    kind: 'text',
    layer: 'rooms',
    objectId,
    text,
    font: 'instrument-sans-600',
    sizePt,
    letterSpacingPt,
    widthPt:
      measureTextPt(DRAWING_FONTS['instrument-sans-600'], text, sizePt) +
      letterSpacingPt * ([...text].length - 1),
    at: { x, y: -ELEVATION_TITLE_DROP_IN },
    rotationDeg: 0,
    align: 'center',
  };
}

/** The height dimensions one K-2 elevation prints, sized for `scale` (paper inches per model inch). */
export function cabinetElevationDimensions(
  subject: CabinetElevationSubject,
  objects: readonly ModelObject[],
  scale: number = K2_DEFAULT_SCALE,
): ElevationDimension[] {
  const all =
    subject.kind === 'wall'
      ? elevationDimensions(objects, subject.wallId, subject.side, {
          paperPtPerIn: 72,
          modelInPerPt: 1 / (72 * scale),
        })
      : (runSideElevation(objects, subject.runId, subject.side)?.dimensions ?? []);
  return all.filter((d) => K2_DIMENSION_KINDS.has(d.kind));
}

/**
 * One K-2 elevation as a drawing list, in elevation inches (x left to right for the viewer, y up from the floor), with
 * its dimensions sized for `scale` (paper inches per model inch); null when its wall or run is not in the model.
 */
export function cabinetElevationDrawingList(
  subject: CabinetElevationSubject,
  objects: readonly ModelObject[],
  level: string,
  scale: number = K2_DEFAULT_SCALE,
): DrawingList | null {
  const title = cabinetElevationTitle(subject, objects);
  if (subject.kind === 'wall') {
    const e = wallFaceElevation(objects, subject.wallId, subject.side);
    if (e === null) return null;
    const { cabinets, counters } = faceCabinets(objects, e);
    const dims = cabinetElevationDimensions(subject, objects, scale);
    const items: DrawingItem[] = [
      ...gray(e.items),
      ...cabinets.flatMap((c) => c.items),
      ...counters.flatMap((c) => c.items),
      ...dims.flatMap((d) => d.items),
      titleItem(title, e.wallId, e.insideLength / 2),
    ];
    return { level, items, omitted: [] };
  }
  const r = runSideElevation(objects, subject.runId, subject.side);
  if (r === null) return null;
  // The floor line (a 'rooms' line of the run) prints gray; the cabinets and counters dark.
  const isFloorLine = (i: DrawingItem) =>
    i.kind === 'line' && i.layer === 'rooms' && lower(i.objectId) === lower(r.runId);
  const items: DrawingItem[] = [
    ...r.items
      .filter((i) => i.layer !== 'dimensions')
      .map((i) => (isFloorLine(i) ? { ...i, pen: 'gray' as const } : i)),
    ...r.dimensions.filter((d) => K2_DIMENSION_KINDS.has(d.kind)).flatMap((d) => d.items),
    titleItem(title, r.runId, r.width / 2),
  ];
  return { level, items, omitted: [] };
}

/**
 * A K-2 elevation viewport's elevations, one drawing list per cell of its area, in sheet order (shared by the sheet
 * worker and the PDF export job, so the preview and the PDF print the same lists).
 */
export function cabinetElevationViewportLists(
  objects: readonly StoredObject[],
  level: string,
  view: SheetView | undefined,
  area: SheetArea,
  scale?: number | null,
): { subject: CabinetElevationSubject; title: string; list: DrawingList; area: SheetArea }[] {
  const shown = viewObjects(objects, view);
  const drawn = cabinetElevationSubjects(shown, level).flatMap((subject) => {
    const list = cabinetElevationDrawingList(subject, shown, level, scale ?? K2_DEFAULT_SCALE);
    return list === null ? [] : [{ subject, title: cabinetElevationTitle(subject, shown), list }];
  });
  const cells = elevationCells(area, drawn.length);
  return drawn.map((d, i) => ({ ...d, area: cells[i]! }));
}
