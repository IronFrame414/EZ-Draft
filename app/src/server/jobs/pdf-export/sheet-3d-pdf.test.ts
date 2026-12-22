// EZD-3096 (spec "Sheets and export > Export": "PDF with vector linework"; spec additions
// 2026-12-19-model-2-5d-build-spec.md "Export": a 3D line drawing on a sheet "as true vector lines with hidden lines
// removed"; behavior test 13; AC-EZD-3096-1, -2, -3): a sheet with one 3D line drawing written to PDF and read back with
// pdf.js (write-pdf.test.ts's method): the stroked segments inside the drawing's /EZ_view3d_<view> marked content, in
// paper inches.
//
// Expected values: the model is hidden-line.test.ts's (AC-EZD-3094-2): a 24" x 24" x 34 1/2" base box at x 0 to 24",
// and 4' in front of it (south) a 96" tall wall from x -24" to 48". Seen from the south its 72" x 96" face is all that
// shows. The drawing is fitted to the viewport's column as the Sheets screen fits it (vault/build/assumptions/EZD-3095.md
// "Where a 3D drawing sits on the sheet and how it is fitted": scaled alike in x and y to the column less a 5% inset of
// its smaller side, centred), so the face's outline on paper is worked out here from those rules.
import { describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  type CabinetBoxData,
  type CabinetRunData,
  type SheetArea,
  type StoredObject,
  type WallData,
} from '@ezdraft/geometry';
import { paperInches, sheetDrawingArea } from '../../../lib/sheets/sheet-set';
import { viewportAreas, type SheetViewport } from '../../../lib/sheets/viewport';
import { objectsMap, sheet3dDrawings, type View3dCamera } from '../../../lib/sheets/viewport-3d';
import { sheetViewportAreas } from '../../../lazy/sheets/renderer';
import { runHiddenLine } from '../../../workers/hidden-line-job';
import { writePdf } from './write-pdf';
import { sheet3dLines } from './sheet-3d-lines';

const uid = (n: number) => `30960000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(1);
const VIEW = uid(99);
const obj = (n: number, type: string, data: unknown): StoredObject => ({
  id: uid(n),
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const floor = obj(1, 'floor', { name: 'Floor 1', order: 1 });
const boxData: CabinetBoxData = {
  status: 'new',
  level: LEVEL,
  attributes: {
    code: 'B24',
    boxType: 'base',
    width: 24,
    depth: 24,
    height: 34.5,
    faceLayout: 'drawer_door_1',
    hingeSide: 'left',
    finishedEnds: 'none',
    catalogItemId: null,
    finish: null,
  },
};
const cabinet = obj(2, 'cabinet_box', boxData);
const runData: CabinetRunData = {
  geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
  level: LEVEL,
  attributes: { name: 'Island', base: [cabinet.id], upper: [] },
};
const run = obj(3, 'cabinet_run', runData);
function wall(status: WallData['status']): StoredObject {
  const made = createWallData({
    start: { x: -24, y: -48 },
    end: { x: 48, y: -48 },
    level: LEVEL,
    thicknessSide: 'right',
    status,
    height: 96,
  });
  if (!made.ok) throw new Error(made.reason);
  return obj(4, 'wall', made.data);
}
const MODEL = [floor, cabinet, run, wall('existing')];
// From the south looking north, up up.
const FRONT: View3dCamera = { id: VIEW, position: [12, -500, 17], target: [12, 0, 17], up: [0, 0, 1] };
const VIEWPORTS: SheetViewport[] = [
  { id: uid(50), sheet: 'A3.0', kind: '3d', level: null, view: 'proposed', scale: 'nts', savedView: VIEW },
];
const SIZE = '24x36' as const;
const PAGE_H_IN = paperInches(SIZE).height;
const TOL = 1e-3;

type M = number[];
const mult = (a: M, b: M): M => [
  a[0]! * b[0]! + a[2]! * b[1]!,
  a[1]! * b[0]! + a[3]! * b[1]!,
  a[0]! * b[2]! + a[2]! * b[3]!,
  a[1]! * b[2]! + a[3]! * b[3]!,
  a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
  a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
];
const apply = (m: M, x: number, y: number): [number, number] => [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!];
const tagOf = (arg: unknown): string | null =>
  typeof arg === 'string' ? arg : ((arg as { name?: string } | null)?.name ?? null);
const STROKING = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.closeFillStroke]);
const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);

type Seg = { x1: number; y1: number; x2: number; y2: number };

// The stroked straight segments under `tag`, in paper inches with y down (PDF user space is y up from the bottom).
function taggedSegments(opList: { fnArray: number[]; argsArray: unknown[][] }, tag: string): Seg[] {
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  const tags: (string | null)[] = [];
  const out: Seg[] = [];
  const paper = (p: [number, number]): [number, number] => [p[0] / 72, PAGE_H_IN - p[1] / 72];
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mult(ctm, args as M);
    else if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) tags.push(tagOf(args[0]));
    else if (fn === OPS.endMarkedContent) tags.pop();
    else if (fn === OPS.constructPath) {
      const [op, [buffer]] = args as [number, [ArrayLike<number> | undefined]];
      if (!STROKING.has(op) || !buffer || !tags.includes(tag)) return;
      let cur: [number, number] | null = null;
      for (let k = 0; k < buffer.length; ) {
        const code = buffer[k++];
        if (code === 0) {
          cur = paper(apply(ctm, buffer[k]!, buffer[k + 1]!));
          k += 2;
        } else if (code === 1) {
          const p = paper(apply(ctm, buffer[k]!, buffer[k + 1]!));
          if (cur) out.push({ x1: cur[0], y1: cur[1], x2: p[0], y2: p[1] });
          cur = p;
          k += 2;
        } else if (code === 2) k += 6;
        else if (code === 3) k += 4;
      }
    }
  });
  return out;
}

const TAG = `EZ_view3d_${VIEW.replace(/-/g, '_')}`;

async function pagePdf(objects: readonly StoredObject[], areas: readonly SheetArea[]) {
  const views3d = await sheet3dLines({ objects, viewports: VIEWPORTS, areas, views: [FRONT] });
  const bytes = await writePdf({
    size: SIZE,
    title: 'Golfview',
    bookmarks: false,
    sheets: [
      {
        number: 'A3.0',
        title: 'Proposed floor plan',
        scaleLabel: 'NTS',
        stampAreas: true,
        viewports: [],
        views3d: views3d.map((v) => ({ savedView: v.savedView, lines: v.lines })),
      },
    ],
  });
  const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const page = await pdf.getPage(1);
  return (await page.getOperatorList()) as unknown as { fnArray: number[]; argsArray: unknown[][] };
}

// The wall face's outline on paper: the drawing's bounds are the face, x -24" to 48", z 0 to 96" (72" x 96").
function faceOnPaper(area: SheetArea) {
  const inset = 0.05 * Math.min(area.width, area.height);
  const k = Math.min((area.width - 2 * inset) / 72, (area.height - 2 * inset) / 96);
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  // Model point (x, z) to paper: the bounds' centre (12", 48") to the area's centre, paper y down.
  const at = (x: number, z: number) => ({ x: cx + (x - 12) * k, y: cy - (z - 48) * k });
  return { left: at(-24, 0).x, right: at(48, 0).x, top: at(0, 96).y, bottom: at(0, 0).y, at };
}

const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
const within = (v: number, lo: number, hi: number) => v >= lo - TOL && v <= hi + TOL;

// The length of [lo, hi] covered by the segments on the line `side` = `at` (overlaps counted once).
function covered(segs: Seg[], side: 'x' | 'y', at: number, lo: number, hi: number): number {
  const [a1, a2, o1, o2] = side === 'x' ? (['x1', 'x2', 'y1', 'y2'] as const) : (['y1', 'y2', 'x1', 'x2'] as const);
  const spans = segs
    .filter((s) => near(s[a1], at) && near(s[a2], at))
    .map((s) => [Math.min(s[o1], s[o2]), Math.max(s[o1], s[o2])] as const)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = lo;
  for (const [a, b] of spans) {
    const from = Math.max(a, end);
    const to = Math.min(b, hi);
    if (to > from) total += to - from;
    end = Math.max(end, b);
  }
  return total;
}

const canon = (segs: readonly Seg[]) =>
  segs
    .map((s) => (s.x1 - s.x2 || s.y1 - s.y2) <= 0 ? s : { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 })
    .sort((s, t) => s.x1 - t.x1 || s.y1 - t.y1 || s.x2 - t.x2 || s.y2 - t.y2);

describe('EZD-3096 a 3D line drawing prints as vector lines', () => {
  const [area] = viewportAreas(sheetDrawingArea(SIZE), 1);

  it('AC-EZD-3096-1 the page strokes the drawing as line paths and places no image for it', async () => {
    const ops = await pagePdf(MODEL, [area!]);
    expect(taggedSegments(ops, TAG).length).toBeGreaterThan(0);
    expect(ops.fnArray.filter((fn) => IMAGES.has(fn))).toEqual([]);
  });

  it('AC-EZD-3096-2 the cabinet behind the wall has no segment and the wall’s outline is drawn whole', async () => {
    const segs = taggedSegments(await pagePdf(MODEL, [area!]), TAG);
    const f = faceOnPaper(area!);
    // Every segment lies on the face's outline: none of the cabinet's edges (x 0" and 24", z 34 1/2") inside it.
    for (const s of segs) {
      const onSide =
        (near(s.x1, f.left) && near(s.x2, f.left)) ||
        (near(s.x1, f.right) && near(s.x2, f.right)) ||
        (near(s.y1, f.top) && near(s.y2, f.top)) ||
        (near(s.y1, f.bottom) && near(s.y2, f.bottom));
      expect(onSide, JSON.stringify(s)).toBe(true);
      for (const x of [s.x1, s.x2]) expect(within(x, f.left, f.right)).toBe(true);
      for (const y of [s.y1, s.y2]) expect(within(y, f.top, f.bottom)).toBe(true);
    }
    expect(covered(segs, 'x', f.left, f.top, f.bottom)).toBeCloseTo(f.bottom - f.top, 3);
    expect(covered(segs, 'x', f.right, f.top, f.bottom)).toBeCloseTo(f.bottom - f.top, 3);
    expect(covered(segs, 'y', f.top, f.left, f.right)).toBeCloseTo(f.right - f.left, 3);
    expect(covered(segs, 'y', f.bottom, f.left, f.right)).toBeCloseTo(f.right - f.left, 3);
    // The cabinet's top edge (z 34 1/2", x 0 to 24") would stand here; nothing is drawn there.
    const top = f.at(0, 34.5).y;
    expect(segs.filter((s) => near(s.y1, top) && near(s.y2, top))).toEqual([]);
  });

  it('AC-EZD-3096-2 with the wall marked Demo the cabinet’s edges print instead', async () => {
    const segs = taggedSegments(await pagePdf([floor, cabinet, run, wall('demo')], [area!]), TAG);
    // The drawing is now the cabinet's 24" x 34 1/2" face alone; its top and bottom edges span the fitted width.
    expect(segs.length).toBeGreaterThan(0);
    const ys = segs.flatMap((s) => [s.y1, s.y2]);
    const xs = segs.flatMap((s) => [s.x1, s.x2]);
    const k = Math.min((area!.width - 2 * 0.05 * Math.min(area!.width, area!.height)) / 24, (area!.height - 2 * 0.05 * Math.min(area!.width, area!.height)) / 34.5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(24 * k, 3);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(34.5 * k, 3);
  });

  it('AC-EZD-3096-3 the page’s segments equal the Sheets preview’s for the same model and view, in the same place', async () => {
    // The preview: the Sheets screen's areas (lazy/sheets renderer sheetViewportAreas) and the worker's job function.
    const objects = objectsMap(MODEL);
    const previewAreas = sheetViewportAreas({ objects, size: SIZE, viewports: VIEWPORTS, sheet: 'A3.0' });
    const [preview] = await sheet3dDrawings({
      objects,
      areas: previewAreas,
      viewports: VIEWPORTS,
      views: [FRONT],
      known: true,
      run: (input) => runHiddenLine(input),
    });
    expect(preview!.lines.length).toBeGreaterThan(0);
    // The export's areas are the set pages' columns of the same drawing area (no stamp box moved).
    const printed = canon(taggedSegments(await pagePdf(MODEL, [area!]), TAG));
    const want = canon(preview!.lines);
    expect(printed.length).toBe(want.length);
    printed.forEach((s, i) => {
      const w = want[i]!;
      for (const key of ['x1', 'y1', 'x2', 'y2'] as const) expect(s[key]).toBeCloseTo(w[key], 3);
    });
  });
});
