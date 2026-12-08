// EZD-1405 (S17 Tab: Plan; vault/build/assumptions/EZD-1405.md Settled "What the Plan tab draws"; 11 Budgets
// download.field-pack): drawing items (model inches, y up) worked out on the server into the marks the phone draws
// (SVG, y down): each line, arc, fill, hatch and text with its place, its pen width and dashes in the sheet's pens
// (geometry SHEET_PEN_IN, sheetDash) at the drawing's scale (`inPerPt`, model inches per printed point), and its text
// size, so the plan reads as the A3.0 sheet does and the phone's first download holds no drawing maths. Each mark
// carries its object id and layer; a plan mark also carries the Layers switch it belongs to.
import { SHEET_PEN_IN, sheetDash, type DrawingItem, type LineWeightRole, type Point } from '@ezdraft/geometry';

type Pen = {
  // Stroke width and, when dashed, the dashes, in model inches.
  w: number;
  d?: string;
  // 1: a reference line (drawn grey).
  r?: 1;
};
type Base = { id: string; l: string; g?: string };
export type Mark =
  // A line: x1, y1, x2, y2.
  | (Base & Pen & { k: 'l'; a: [number, number, number, number] })
  // An arc: its path.
  | (Base & Pen & { k: 'p'; p: string })
  // A fill: its polygon points.
  | (Base & { k: 'f'; p: string })
  // A hatch: its segments, each x1, y1, x2, y2.
  | (Base & Pen & { k: 'h'; s: [number, number, number, number][] })
  // A text: its middle, size, text; `m` 1 for the mono face; `a` its turn in degrees (SVG, clockwise).
  | (Base & { k: 't'; x: number; y: number; z: number; t: string; m?: 1; a?: number });

// Model inches to the 1/1000": enough for a phone screen, and a smaller stored pack.
const n = (v: number) => Math.round(v * 1000) / 1000;

/** The pens are paper inches; on the phone they are drawn at the drawing's scale, one paper inch = 72 points. */
function pen(item: DrawingItem & { role: LineWeightRole }, inPerPt: number): Pen {
  const perPaperIn = 72 * inPerPt;
  const dash = sheetDash(item.role, item.layer);
  return {
    w: n(Math.max(SHEET_PEN_IN[item.role] * perPaperIn, 0.5)),
    ...(dash === null ? {} : { d: dash.map((x) => n(x * perPaperIn)).join(' ') }),
    ...(item.layer === 'reference' ? { r: 1 as const } : {}),
  };
}

function arcPath(c: Point, r: number, a0: number, a1: number): string {
  const sweep = ((a1 - a0) % 360 + 360) % 360;
  if (sweep === 0 || Math.abs(a1 - a0) >= 360) {
    // A full circle: two half arcs.
    return `M${n(c.x + r)} ${n(-c.y)}A${n(r)} ${n(r)} 0 1 0 ${n(c.x - r)} ${n(-c.y)}A${n(r)} ${n(r)} 0 1 0 ${n(c.x + r)} ${n(-c.y)}`;
  }
  const rad = (d: number) => (d * Math.PI) / 180;
  const sx = c.x + r * Math.cos(rad(a0));
  const sy = -(c.y + r * Math.sin(rad(a0)));
  const ex = c.x + r * Math.cos(rad(a0 + sweep));
  const ey = -(c.y + r * Math.sin(rad(a0 + sweep)));
  // Counter-clockwise in model space is clockwise once y is flipped (sweep flag 0).
  return `M${n(sx)} ${n(sy)}A${n(r)} ${n(r)} 0 ${sweep > 180 ? 1 : 0} 0 ${n(ex)} ${n(ey)}`;
}

/** One item's mark; `group` is the plan's Layers switch for it. */
export function markOf(item: DrawingItem & { group?: string }, inPerPt: number): Mark {
  const base: Base = {
    id: item.objectId,
    l: item.layer,
    ...(item.group === undefined ? {} : { g: item.group }),
  };
  switch (item.kind) {
    case 'line':
      return { ...base, ...pen(item, inPerPt), k: 'l', a: [n(item.from.x), n(-item.from.y), n(item.to.x), n(-item.to.y)] };
    case 'arc':
      return { ...base, ...pen(item, inPerPt), k: 'p', p: arcPath(item.center, item.radius, item.startAngle, item.endAngle) };
    case 'fill':
      return { ...base, k: 'f', p: item.points.map((p) => `${n(p.x)},${n(-p.y)}`).join(' ') };
    case 'hatch':
      return {
        ...base,
        ...pen(item, inPerPt),
        k: 'h',
        s: item.segments.map((s) => [n(s.from.x), n(-s.from.y), n(s.to.x), n(-s.to.y)]),
      };
    case 'text':
      return {
        ...base,
        k: 't',
        x: n(item.at.x),
        y: n(-item.at.y),
        z: n(item.sizePt * inPerPt),
        t: item.text,
        ...(item.font === 'dm-mono-400' ? { m: 1 as const } : {}),
        ...(item.rotationDeg === 0 ? {} : { a: n(-item.rotationDeg) }),
      };
  }
}

export function marksOf(items: readonly (DrawingItem & { group?: string })[], inPerPt: number): Mark[] {
  return items.map((i) => markOf(i, inPerPt));
}
