// EZD-743 (AC-EZD-743-1; vault/build/assumptions/EZD-743.md Settled "Duct run data, drawing and wording"): the duct
// runs, each a double line at the duct's plan width in the hidden-line weight, with its size label centred on its
// longest segment (`ductRunItems`). EZD-738: moved here from lazy/room-fields/details-drawing.ts (which re-exports it)
// so the plan and the M1.0 sheet (lazy/mechanical-sheet) draw the same runs. Pure.
import {
  DRAWING_FONTS,
  ductPlanWidth,
  ductSizeLabel,
  measureTextPt,
  type DrawingItem,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';

// EZD-743: one side of a run, offset by `off` (left of the run's direction when positive). Each corner is mitred: the
// two offset lines meet on the corner's bisector; a corner that doubles back falls back to the plain offset.
function offsetPath(pts: readonly Point[], off: number): Point[] {
  const normals: Point[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    normals.push(len === 0 ? { x: 0, y: 0 } : { x: -(b.y - a.y) / len, y: (b.x - a.x) / len });
  }
  return pts.map((p, i) => {
    const n1 = normals[Math.max(0, i - 1)]!;
    const n2 = normals[Math.min(normals.length - 1, i)]!;
    const sum = { x: n1.x + n2.x, y: n1.y + n2.y };
    const sl = Math.hypot(sum.x, sum.y);
    if (sl < 1e-9) return { x: p.x + n2.x * off, y: p.y + n2.y * off };
    const m = { x: sum.x / sl, y: sum.y / sl };
    const k = off / (m.x * n2.x + m.y * n2.y);
    return { x: p.x + m.x * k, y: p.y + m.y * k };
  });
}

// EZD-743: the duct runs of `level`, in their status layer.
export function ductRunItems(
  objects: readonly ModelObject[],
  level: string,
  textPt: number,
): DrawingItem[] {
  const out: DrawingItem[] = [];
  const font = DRAWING_FONTS['dm-mono-400'];
  const lvl = level.toLowerCase();
  for (const o of objects) {
    if (o.type !== 'duct_run' || o.data.level.toLowerCase() !== lvl) continue;
    const base = { layer: o.data.status, objectId: o.id } as const;
    const pts = o.data.geometry.points;
    const half = ductPlanWidth(o.data.attributes.size) / 2;
    for (const side of [half, -half]) {
      const path = offsetPath(pts, side);
      for (let i = 0; i + 1 < path.length; i++)
        out.push({ ...base, kind: 'line', role: 'hidden', from: path[i]!, to: path[i + 1]! });
    }
    let longest = 0;
    let best = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const len = Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
      if (len > longest) {
        longest = len;
        best = i;
      }
    }
    const a = pts[best]!;
    const b = pts[best + 1]!;
    let rotationDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (rotationDeg <= -90) rotationDeg += 180;
    else if (rotationDeg > 90) rotationDeg -= 180;
    const text = ductSizeLabel(o.data.attributes.size);
    out.push({
      ...base,
      kind: 'text',
      text,
      font: 'dm-mono-400',
      sizePt: textPt,
      widthPt: measureTextPt(font, text, textPt),
      at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      rotationDeg,
      align: 'center',
    });
  }
  return out;
}
