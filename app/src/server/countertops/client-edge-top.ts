// EZD-1209 (S18b Layout "material line 'Quartz · [Color] · 3 cm thick'", "Large cross-section card with dimensions",
// "Mini plan of edges it applies to"; S18b Controls "Cross-section drawing ... dims 1 1/2" (overhang) and 3 cm
// (thickness)", "Mini plan | Blue edges show where the profile applies; 'about 33 linear ft' | Exposed edges only";
// board S18bClientEdge; vault/build/assumptions/EZD-1209.md Settled "Cross-section, material line and mini plan",
// "Edge price total and LF numbers"): what the client's edge step shows about its top, worked out on the server from
// the sent version's piece data so the page loads no editor or geometry code. Pure.
import {
  CM_PER_IN,
  countertopEdgeSegment,
  countertopExposedEdgeLf,
  countertopPieceDataSchema,
  isExposedEdgeKind,
  type CountertopPieceData,
} from '@ezdraft/geometry';
import type { ClientEdgeTop } from '../../components/client/client-page-model';
import { formatInches } from '../../lib/catalog/catalog';

// The mini plan's box (board: a small plan beside the "Applies to the blue edges" line).
export const MINI_PLAN_MAX = 64;
const PAD = 3;

const num = (v: number) => String(Math.round(v * 10) / 10);

// The overhang the cross-section dimensions: the one most of the top's plain exposed edges stand out (a seating side
// or flush end is not the profile's typical section); the smaller on a tie; else the largest exposed overhang.
export function sectionOverhang(piece: CountertopPieceData): number {
  const counts = new Map<number, number>();
  for (const e of piece.attributes.edges) {
    if (e.kind === 'exposed' && e.overhang > 0) counts.set(e.overhang, (counts.get(e.overhang) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [v, n] of counts) {
    const bn = best === null ? 0 : counts.get(best)!;
    if (best === null || n > bn || (n === bn && v < best)) best = v;
  }
  if (best !== null) return best;
  return Math.max(0, ...piece.attributes.edges.filter((e) => isExposedEdgeKind(e.kind)).map((e) => e.overhang));
}

// The top's outline and exposed edges as path data, as the plan shows them (north up), scaled into a box at most MINI_PLAN_MAX on its long side.
export function miniPlan(piece: CountertopPieceData): ClientEdgeTop['plan'] {
  const pts = piece.geometry.outline;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  const w = Math.max(...xs) - minX;
  const h = maxY - Math.min(...ys);
  const k = (MINI_PLAN_MAX - 2 * PAD) / Math.max(w, h, 1);
  // Plan y runs up (the editor draws -y), screen y down.
  const at = (p: { x: number; y: number }) => `${num((p.x - minX) * k + PAD)} ${num((maxY - p.y) * k + PAD)}`;
  const outline = `M${pts.map(at).join(' L')} Z`;
  const exposed = piece.attributes.edges
    .map((e, i) => {
      if (!isExposedEdgeKind(e.kind)) return null;
      const [a, b] = countertopEdgeSegment(pts, i);
      return `M${at(a)} L${at(b)}`;
    })
    .filter((d): d is string => d !== null)
    .join(' ');
  return { width: Math.ceil(w * k + 2 * PAD), height: Math.ceil(h * k + 2 * PAD), outline, exposed };
}

/** The edge step's top, or null when the sent model's object is not a well formed countertop piece. */
export function clientEdgeTop(rawPiece: unknown, materialName: string | null): ClientEdgeTop | null {
  const parsed = countertopPieceDataSchema.safeParse(rawPiece);
  if (!parsed.success) return null;
  const piece = parsed.data;
  return {
    materialName: materialName !== null && materialName.trim() !== '' ? materialName : null,
    thicknessCm: String(Math.round(piece.attributes.thickness * CM_PER_IN * 10) / 10),
    overhang: formatInches(sectionOverhang(piece)),
    exposedLf: Math.round(countertopExposedEdgeLf(piece)),
    plan: miniPlan(piece),
  };
}
