// EZD-738 (Q-0179 "a tile layout sheet"; vault/build/assumptions/EZD-738.md Settled "Which sheets": "A7.0 Tile layout
// (floor tile plans and tiled wall elevations with cuts; EZD-733)", "Tile cut list": cuts are drawn, no cut list;
// AC-EZD-738-1; 11 rule 7): the tiled wall elevations of A7.0 (and A7.1 ... for further floors), a lazy module loaded by
// import() from the sheet worker (workers/sheet-job.ts runSheetJob) and the PDF export job only when a set has a tile
// sheet, so both print the same drawings (R7). The floor tile plan is the sheet's plan viewport: the plan already
// draws each floor layout's pieces over its room (EZD-733, packages/geometry drawing/build.ts).
//
// Each wall face with a tile layout on the sheet's floor is drawn as its interior elevation (the same elevation, with
// the same letter, as A4.0 draws: packages/geometry elevations/wall-elevation.ts) with the layout's pieces over it,
// cut pieces where the wall's edge or the layout's height trims them, in the layout's status layer. The elevations
// share the part of the drawing area under the plan (lib/sheets/trade-tables.ts tileSheetPlan) in a grid
// (lib/sheets/elevation-sheet.ts elevationCells), each at 1/2" = 1'-0" (09h elevations) or smaller to fit, with its own
// scale bar and check dimension.
// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"): the wall's openings are cut out of the
// layout's pieces (tile/layout.ts cutTileOpenings) and the pieces are drawn by their lines (tilePieceEdges), so no tile
// line runs through a door or window.
import {
  SHEET_SIZES,
  cabinetRunLayout,
  cutTileOpenings,
  splitPrintMarkBand,
  tileLayoutPieces,
  tileLayoutRegion,
  tilePieceEdges,
  wallTileOpenings,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type Point,
  type SheetArea,
  type SheetSize,
  type SheetSvg,
  type SheetView,
  type StoredObject,
  type TileLayoutObject,
} from '@ezdraft/geometry';
import { elevationDrawingList, elevationSubjects } from '@ezdraft/geometry/elevations';
import { elevationCells } from '../../lib/sheets/elevation-sheet';
import { tileSheetPlan, wallTileFaces } from '../../lib/sheets/trade-tables';
import { viewportScaleFactor } from '../../lib/sheets/viewport';
import {
  SHEET_LABEL_PT,
  drawInArea,
  ntsScale,
  viewObjects,
  type SheetTileWallsJobInput,
} from '../../workers/sheet-job';

// 09h "1/2\" = 1'-0\" elevations".
const ELEVATION_SCALE = viewportScaleFactor('1/2')!;
const lower = (s: string) => s.toLowerCase();

export type TileWallDrawing = { list: DrawingList; scale: number; area: SheetArea };

// The elevation's x for a distance along the wall from its start, as wall-elevation.ts lays out the face: the first
// cabinet run on the face sets it; with none, the left face reads from the wall's end to its start.
function faceFrame(
  objects: readonly ModelObject[],
  wallId: string,
  side: 'left' | 'right',
  length: number,
): (s: number) => number {
  for (const o of objects) {
    if (o.type !== 'cabinet_run' || o.data.geometry.hostWallId === null) continue;
    if (lower(o.data.geometry.hostWallId) !== lower(wallId)) continue;
    const face = cabinetRunLayout(o, objects).face;
    if (face !== null && face.side === side) return (s) => face.offset + face.along * s;
  }
  return side === 'left' ? (s) => length - s : (s) => s;
}

// The tile layout's pieces on its wall face, in the elevation's x and y.
function wallTileItems(t: TileLayoutObject, objects: readonly ModelObject[]): DrawingItem[] {
  const host = t.data.geometry.host;
  if (host.kind !== 'wall') return [];
  const wall = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(host.wallId));
  if (wall === undefined || wall.type !== 'wall') return [];
  const region = tileLayoutRegion(t, objects);
  const laid = tileLayoutPieces(t, objects);
  if (region === null || laid === null) return [];
  const openings = wallTileOpenings(t, objects);
  const tiles = cutTileOpenings(laid, openings);
  const { start, end } = wall.data.geometry;
  const X = faceFrame(objects, wall.id, host.side, Math.hypot(end.x - start.x, end.y - start.y));
  const at = (p: Point): Point => ({ x: X(p.x), y: p.y });
  return [
    {
      kind: 'hatch',
      role: 'beyond',
      layer: t.data.status,
      objectId: t.id,
      boundary: region.map(at),
      segments: tiles.pieces.flatMap((piece) =>
        tilePieceEdges(piece, openings).map(([from, to]) => ({ from: at(from), to: at(to) })),
      ),
    },
  ];
}

/**
 * The tiled wall elevations of a floor in the sheet's walls area (none when the floor has no wall tile layout), each
 * with its scale and cell.
 */
export function tileWallDrawings(
  objects: readonly StoredObject[],
  level: string,
  size: SheetSize,
): TileWallDrawing[] {
  // The tile sheet shows the work as built: the Proposed view (as its plan viewport by default).
  const view: SheetView = 'proposed';
  const shown = viewObjects(objects, view);
  const faces = wallTileFaces(objects, level);
  if (faces.length === 0) return [];
  const layouts = shown.filter(
    (o): o is ModelObject & TileLayoutObject =>
      o.type === 'tile_layout' && o.data.geometry.host.kind === 'wall' && lower(o.data.level) === lower(level),
  );
  const subjects = elevationSubjects(shown, level).filter(
    (s) => s.wallId !== null && faces.includes(`${lower(s.wallId)}|${s.side}`),
  );
  const { walls } = tileSheetPlan(size, subjects.length);
  if (walls === null) return [];
  const cells = elevationCells(walls, subjects.length);
  return subjects.map((subject, i) => {
    const base = elevationDrawingList(subject, shown, { level, titlePt: SHEET_LABEL_PT });
    const tile = layouts
      .filter((t) => {
        const h = t.data.geometry.host;
        return h.kind === 'wall' && lower(h.wallId) === lower(subject.wallId!) && h.side === subject.side;
      })
      .flatMap((t) => wallTileItems(t, shown));
    const list: DrawingList = { ...base, items: [...base.items, ...tile] };
    const cell = cells[i]!;
    return { list, scale: Math.min(ELEVATION_SCALE, ntsScale(list, splitPrintMarkBand(cell).drawing)), area: cell };
  });
}


export function tileWallsSheetJob(input: SheetTileWallsJobInput['tileWalls']): SheetSvg {
  if (
    typeof input !== 'object' ||
    input === null ||
    typeof input.sheet !== 'string' ||
    typeof input.level !== 'string' ||
    !SHEET_SIZES.includes(input.size) ||
    !Array.isArray(input.objects)
  )
    throw new Error('sheet_input');
  const svgs = tileWallDrawings(input.objects, input.level, input.size).map((d) => drawInArea(d.list, d.scale, d.area));
  return { markup: svgs.map((s) => s.markup).join(''), shown: [...new Set(svgs.flatMap((s) => s.shown))].sort() };
}
