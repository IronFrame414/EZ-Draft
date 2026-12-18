// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; AC-EZD-913-1; vault/build/assumptions/EZD-913.md
// Settled "What is written", "Sheets"): the DXF writer. Drawing lists in, DXF text out; no database, no Storage.
//
// One DXF ($ACADVER AC1021, $INSUNITS 1, 1 unit = 1") from the same EZD-238 drawing lists as the plan and the PDF:
// - Model space holds the open floor's plan in model inches.
// - Each sheet's linework is a block "SHEET {number}" in paper inches (y up): its border and each viewport's drawing
//   placed exactly as the PDF places it (write-pdf.ts placement). The writer cannot write LAYOUT objects, so each block
//   is inserted in model space in sheet order, in a row below the model's extents with a 24" gap, scaled by the
//   sheet's plan scale factor so the plan on it matches the model 1:1.
// Items: a line is a LINE, a fill (a wall outline, a room outline) a closed LWPOLYLINE, an arc an ARC, text a TEXT, a
// hatch its pattern segments as LINEs on EZ-PATT. Dimensions are drawn by the drawing list as lines and text, so they
// stay LINE + TEXT (DIMENSION entities and line weights were not proven by the EZD-029 spike).
// EZD-2174 (AC-EZD-2174-1): a sheet's revision clouds (the PDF page's `clouds`, paper inches) go in its block on
// EZ-REV, drawn as the PDF draws them: each scallop an ARC (packages/geometry cloudScallops), the delta tag a closed
// LWPOLYLINE with the revision number as TEXT in it (at the sheet note size, as the PDF). The layer is written only when a sheet has a cloud.
import {
  Colors,
  DxfWriter,
  LineTypes,
  LWPolylineFlags,
  TextHorizontalAlignment,
  TextVerticalAlignment,
  Units,
  point3d,
  type DxfBlock,
} from '@tarikjabiri/dxf';
import {
  cloudScallops,
  REVISION_SCALLOP_PAPER_IN,
  SHEET_NOTE_PT,
  type DrawingItem,
  type DrawingLayer,
  type DrawingList,
  type Point,
  type SheetSize,
} from '@ezdraft/geometry';
import { deltaTriangle, type SheetCloud } from '../../../lib/sheets/revision-clouds';
import { paperInches, sheetFrame } from '../../../lib/sheets/sheet-set';
import { placement, type PdfSheet, type PdfViewport } from '../pdf-export/write-pdf';

// Layer names (wording for Josh, vault/build/assumptions/EZD-913.md).
export const DXF_LAYERS = {
  existing: 'EZ-EXIST',
  demo: 'EZ-DEMO',
  new: 'EZ-NEW',
  rooms: 'EZ-ROOM',
  dimensions: 'EZ-DIMS',
  pattern: 'EZ-PATT',
  sheet: 'EZ-SHEET',
  // EZD-2174: revision clouds and their delta tags (wording for Josh, vault/build/assumptions/EZD-2174.md).
  revision: 'EZ-REV',
} as const;


// The gap between the model's extents and the row of sheets, and between two sheets, in model inches.
export const SHEET_GAP_IN = 24;
// Points per inch (text sizes are in points).
const PT_PER_IN = 72;
// The plan scale used where none is given: 1/4" = 1'-0" (paper inches per model inch).
export const DEFAULT_PLAN_SCALE = 1 / 48;

export type DxfStatus = 'existing' | 'demo' | 'new';

export type DxfSheet = {
  number: string;
  // The plan scale of the sheet (paper inches per model inch); null when it has no plan viewport to scale by.
  planScale: number | null;
  viewports: readonly PdfViewport[];
  // EZD-2174: the sheet's revision clouds (paper inches, y down); absent, none.
  clouds?: readonly SheetCloud[];
};

export type DxfInput = {
  size: SheetSize;
  // The open floor's plan in model inches; null when the project has no floor.
  model: DrawingList | null;
  // The scale model-space text is written at (paper inches per model inch), so it reads as on the sheets.
  modelScale: number;
  sheets: readonly DxfSheet[];
  // The status of a flagged item's object (a flagged item goes on its status layer); absent, new.
  statusOf: (objectId: string) => DxfStatus | undefined;
};

export const sheetBlockName = (number: string) => `SHEET ${number}`;

// The DXF layer of one drawing list item.
export function dxfLayerOf(item: DrawingItem, statusOf: DxfInput['statusOf']): string {
  if (item.kind === 'hatch') return DXF_LAYERS.pattern;
  const layer: DrawingLayer = item.layer;
  if (layer === 'flagged') return DXF_LAYERS[statusOf(item.objectId) ?? 'new'];
  // EZD-912: a detail's copy of the architect's linework goes with what exists (no layer of its own).
  if (layer === 'reference') return DXF_LAYERS.existing;
  return DXF_LAYERS[layer];
}

type Sink = Pick<DxfBlock, 'addLine' | 'addLWPolyline' | 'addArc' | 'addText'>;

// Writes one item into `sink`, each point through `P`; `s` is the factor model lengths are multiplied by and `textIn`
// the height in sink units of one point of text.
function writeItem(sink: Sink, item: DrawingItem, layerName: string, P: (p: Point) => Point, s: number, textIn: number) {
  const v = (p: Point) => {
    const q = P(p);
    return point3d(q.x, q.y, 0);
  };
  switch (item.kind) {
    case 'line':
      sink.addLine(v(item.from), v(item.to), { layerName });
      return;
    case 'arc':
      sink.addArc(v(item.center), item.radius * s, item.startAngle, item.endAngle, { layerName });
      return;
    case 'fill':
      sink.addLWPolyline(
        item.points.map((p) => {
          const q = P(p);
          return { point: { x: q.x, y: q.y } };
        }),
        { flags: LWPolylineFlags.Closed, layerName },
      );
      return;
    case 'hatch':
      for (const seg of item.segments) sink.addLine(v(seg.from), v(seg.to), { layerName });
      return;
    case 'text': {
      const at = v(item.at);
      sink.addText(at, item.sizePt * textIn, item.text, {
        layerName,
        rotation: item.rotationDeg,
        horizontalAlignment: TextHorizontalAlignment.Center,
        verticalAlignment: item.layer === 'dimensions' ? TextVerticalAlignment.Bottom : TextVerticalAlignment.Middle,
        secondAlignmentPoint: at,
      });
      return;
    }
  }
}

// The model points an item covers (for the model's extents).
function itemPoints(item: DrawingItem): Point[] {
  switch (item.kind) {
    case 'line':
      return [item.from, item.to];
    case 'arc':
      return [
        { x: item.center.x - item.radius, y: item.center.y - item.radius },
        { x: item.center.x + item.radius, y: item.center.y + item.radius },
      ];
    case 'fill':
      return item.points;
    case 'hatch':
      return item.boundary;
    case 'text':
      return [item.at];
  }
}

// The insert scale of a sheet: model inches per paper inch.
export function sheetInsertScale(sheet: Pick<DxfSheet, 'planScale'>): number {
  return 1 / (sheet.planScale ?? DEFAULT_PLAN_SCALE);
}

// Writes the sheet's block: its border and its viewports' drawings in paper inches, y up.
function writeSheetBlock(dxf: DxfWriter, input: DxfInput, sheet: DxfSheet): void {
  const block = dxf.addBlock(sheetBlockName(sheet.number));
  const { width, height } = paperInches(input.size);
  const { margin } = sheetFrame(input.size);
  block.addLWPolyline(
    [
      { point: { x: margin, y: margin } },
      { point: { x: width - margin, y: margin } },
      { point: { x: width - margin, y: height - margin } },
      { point: { x: margin, y: height - margin } },
    ],
    { flags: LWPolylineFlags.Closed, layerName: DXF_LAYERS.sheet },
  );
  for (const vp of sheet.viewports) {
    const place = placement(vp);
    if (place === null) continue;
    // The PDF's paper space is y down; the block's is y up.
    const P = (p: Point) => {
      const q = place(p);
      return { x: q.x, y: height - q.y };
    };
    // Model length to paper length: the distance two placed points are apart per model inch.
    const a = place({ x: 0, y: 0 });
    const b = place({ x: 1, y: 0 });
    const s = Math.hypot(b.x - a.x, b.y - a.y);
    for (const item of vp.list.items) writeItem(block, item, dxfLayerOf(item, input.statusOf), P, s, 1 / PT_PER_IN);
  }
  for (const c of sheet.clouds ?? []) writeCloud(block, c, height);
}

// One revision cloud in a sheet block (paper inches; the cloud's y down becomes the block's y up, `height` - y).
// A scallop runs counter-clockwise from startAngle to endAngle on y-down paper; flipped, it runs from -endAngle to
// -startAngle, which is counter-clockwise again, as a DXF ARC always is.
function writeCloud(sink: Sink, c: SheetCloud, height: number): void {
  const layerName = DXF_LAYERS.revision;
  const up = (p: Point) => ({ x: p.x, y: height - p.y });
  const norm = (deg: number) => ((deg % 360) + 360) % 360;
  for (const sc of cloudScallops(c.boundary, REVISION_SCALLOP_PAPER_IN)) {
    const at = up(sc.center);
    sink.addArc(point3d(at.x, at.y, 0), sc.radius, norm(-sc.endAngle), norm(-sc.startAngle), { layerName });
  }
  if (c.rev === null) return;
  sink.addLWPolyline(
    deltaTriangle(c.tag).map((p) => ({ point: up(p) })),
    { flags: LWPolylineFlags.Closed, layerName },
  );
  const at = up(c.tag);
  sink.addText(point3d(at.x, at.y, 0), SHEET_NOTE_PT / PT_PER_IN, String(c.rev), {
    layerName,
    horizontalAlignment: TextHorizontalAlignment.Center,
    verticalAlignment: TextVerticalAlignment.Middle,
    secondAlignmentPoint: point3d(at.x, at.y, 0),
  });
}

export function writeDxf(input: DxfInput): string {
  const dxf = new DxfWriter();
  dxf.setUnits(Units.Inches);
  dxf.addLayer(DXF_LAYERS.existing, Colors.White, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.demo, Colors.Red, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.new, Colors.Cyan, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.rooms, Colors.Green, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.dimensions, Colors.Yellow, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.pattern, Colors.Blue, LineTypes.Continuous);
  dxf.addLayer(DXF_LAYERS.sheet, Colors.Magenta, LineTypes.Continuous);
  if (input.sheets.some((s) => (s.clouds?.length ?? 0) > 0))
    dxf.addLayer(DXF_LAYERS.revision, Colors.Red, LineTypes.Continuous);

  // Model space: the open floor's plan as drawn, text at its printed size at the model's scale.
  let minX = 0;
  let minY = 0;
  if (input.model !== null && input.model.items.length > 0) {
    minX = Infinity;
    minY = Infinity;
    const same = (p: Point) => p;
    const textIn = 1 / PT_PER_IN / input.modelScale;
    for (const item of input.model.items) {
      writeItem(dxf, item, dxfLayerOf(item, input.statusOf), same, 1, textIn);
      for (const p of itemPoints(item)) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
      }
    }
  }

  // The sheets: one block each, inserted in sheet order in a row below the model.
  const { width, height } = paperInches(input.size);
  let x = minX;
  for (const sheet of input.sheets) {
    writeSheetBlock(dxf, input, sheet);
    const k = sheetInsertScale(sheet);
    dxf.addInsert(sheetBlockName(sheet.number), point3d(x, minY - SHEET_GAP_IN - height * k, 0), {
      layerName: DXF_LAYERS.sheet,
      scaleFactor: { x: k, y: k, z: k },
    });
    x += width * k + SHEET_GAP_IN;
  }
  return dxf.stringify();
}

// The plan scale of a sheet: its first plan viewport's (a viewport with print marks and a scale).
export function sheetPlanScale(sheet: Pick<PdfSheet, 'viewports'>): number | null {
  for (const vp of sheet.viewports) if (vp.marks !== false && vp.scale !== null) return vp.scale;
  return null;
}
