// EZD-3039 (spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan": "Wall cabinets draw
// dashed over base cabinets. Tall cabinets and appliance spaces draw with an X."; AC-EZD-3039-1 to -4;
// vault/build/assumptions/EZD-3039.md): the hosted cabinets (EZD-3006, EZD-3007) as plan drawing items in model inches.
// A cabinet's footprint is its width along its host by its depth out from the host face: a wall host's face line on
// the hosted side, or an island or peninsula run's stored position and rotation (else the run's start, axis and the
// member's offset, its front on the axis's left). Base cabinets draw a solid outline; tall cabinets and appliance
// spaces (group tall or appliance) a solid outline with both diagonals; wall cabinets a dashed outline, drawn last so
// they show over the rest. Each item is on its cabinet's phase layer, as walls are. Counters are not drawn here. A
// member with no geometry of its own (it stands in its run's list) is not drawn. Pure; no DOM.
import type { CabinetGroup, CabinetRow, ModelObject, Point } from '../schema';
import { cabinetGroup } from '../cabinets/hosting';
import { isCabinetRunMember, type CabinetRunMember } from '../cabinets/run';
import type { PickShape } from '../selection/shapes';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { wallFaceOffsets, type WallObject } from '../walls/wall';
import type { DrawingItem, DrawingLayer } from './types';

/** Back at the start, back at the end, front at the end, front at the start. */
export type CabinetPlanFootprint = readonly [Point, Point, Point, Point];

/** How a cabinet draws on the plan, by its group. */
export type CabinetPlanStyle = 'outline' | 'dashed' | 'crossed';
export function cabinetPlanStyle(group: CabinetGroup): CabinetPlanStyle {
  return group === 'wall' ? 'dashed' : group === 'tall' || group === 'appliance' ? 'crossed' : 'outline';
}

const lower = (s: string) => s.toLowerCase();

const corners = (back: Point, along: Point, out: Point, width: number, depth: number): CabinetPlanFootprint => {
  const b1 = { x: back.x + along.x * width, y: back.y + along.y * width };
  return [
    { x: back.x, y: back.y },
    b1,
    { x: b1.x + out.x * depth, y: b1.y + out.y * depth },
    { x: back.x + out.x * depth, y: back.y + out.y * depth },
  ];
};

/** The member's plan footprint, or null when it has no geometry of its own or its host is not in `objects`. */
export function cabinetPlanFootprint(
  member: CabinetRunMember,
  objects: readonly ModelObject[],
): CabinetPlanFootprint | null {
  const g = member.data.geometry;
  if (g === undefined) return null;
  const { width, depth } = member.data.attributes;
  const host = g.host;
  if (host.kind === 'wall') {
    const wall = objects.find(
      (o): o is WallObject => o.type === 'wall' && lower(o.id) === lower(host.wallId),
    );
    if (wall === undefined) return null;
    const { start, end } = wall.data.geometry;
    const L = Math.hypot(end.x - start.x, end.y - start.y);
    if (L <= COMPARISON_TOLERANCE_IN) return null;
    const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
    // The wall's left normal; the hosted face is that side's face line, the cabinet stands out from it.
    const n = { x: -d.y, y: d.x };
    const { oL, oR } = wallFaceOffsets(wall);
    const face = host.side === 'left' ? oL : oR;
    const out = host.side === 'left' ? n : { x: -n.x, y: -n.y };
    const back = {
      x: start.x + d.x * g.offset + n.x * face,
      y: start.y + d.y * g.offset + n.y * face,
    };
    return corners(back, d, out, width, depth);
  }
  if (g.position !== undefined && g.rotation !== undefined) {
    const a = (g.rotation * Math.PI) / 180;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    // The front is on the width direction's left, so the back is on its right.
    const f = { x: -u.y, y: u.x };
    const back = {
      x: g.position.x - (u.x * width) / 2 - (f.x * depth) / 2,
      y: g.position.y - (u.y * width) / 2 - (f.y * depth) / 2,
    };
    return corners(back, u, f, width, depth);
  }
  const run = objects.find(
    (o): o is Extract<ModelObject, { type: 'cabinet_run' }> =>
      o.type === 'cabinet_run' && lower(o.id) === lower(host.runId),
  );
  if (run === undefined) return null;
  const { start, axis } = run.data.geometry;
  const len = Math.hypot(axis.x, axis.y);
  if (len <= COMPARISON_TOLERANCE_IN) return null;
  const u = { x: axis.x / len, y: axis.y / len };
  const back = { x: start.x + u.x * g.offset, y: start.y + u.y * g.offset };
  return corners(back, u, { x: -u.y, y: u.x }, width, depth);
}

/** A footprint as a pick shape (a quad with its area), so a click inside it selects the cabinet. */
export function cabinetPlanPickShape(footprint: CabinetPlanFootprint): PickShape {
  const [a, b, c, d] = footprint;
  const area =
    Math.abs(
      a.x * b.y - b.x * a.y + (b.x * c.y - c.x * b.y) + (c.x * d.y - d.x * c.y) + (d.x * a.y - a.x * d.y),
    ) / 2;
  return { kind: 'quad', points: [{ ...a }, { ...b }, { ...c }, { ...d }], area };
}

/** The row each member is listed in, by lower-case id; a member in no run's upper row reads as the base row. */
function memberRows(objects: readonly ModelObject[]): Map<string, CabinetRow> {
  const rows = new Map<string, CabinetRow>();
  for (const o of objects) {
    if (o.type !== 'cabinet_run') continue;
    for (const id of o.data.attributes.base) rows.set(lower(id), 'base');
    for (const id of o.data.attributes.upper) rows.set(lower(id), 'upper');
  }
  return rows;
}

const STYLE_ORDER: Record<CabinetPlanStyle, number> = { outline: 0, crossed: 1, dashed: 2 };

/**
 * The plan drawing items of every hosted cabinet on `level` in `objects`: base outlines first, then the tall and
 * appliance outlines with their diagonals, then the dashed wall cabinet outlines; model order within each. Hosts and
 * runs are read from `model` (default `objects`), so a cabinet is drawn while its wall's layer is hidden.
 */
export function cabinetPlanItems(
  objects: readonly ModelObject[],
  level: string,
  model: readonly ModelObject[] = objects,
): DrawingItem[] {
  const rows = memberRows(model);
  const placed: { member: CabinetRunMember; style: CabinetPlanStyle; footprint: CabinetPlanFootprint }[] = [];
  for (const o of objects) {
    if (!isCabinetRunMember(o) || lower(o.data.level) !== lower(level)) continue;
    const footprint = cabinetPlanFootprint(o, model);
    if (footprint === null) continue;
    const style = cabinetPlanStyle(cabinetGroup(o, rows.get(lower(o.id)) ?? 'base'));
    placed.push({ member: o, style, footprint });
  }
  placed.sort((a, b) => STYLE_ORDER[a.style] - STYLE_ORDER[b.style]);
  const items: DrawingItem[] = [];
  for (const { member, style, footprint } of placed) {
    const base = { layer: member.data.status as DrawingLayer, objectId: member.id };
    const edge = (from: Point, to: Point): DrawingItem =>
      style === 'dashed'
        ? { ...base, dash: true, kind: 'line', role: 'hidden', from, to }
        : { ...base, kind: 'line', role: 'beyond', from, to };
    for (let i = 0; i < 4; i++) items.push(edge(footprint[i]!, footprint[(i + 1) % 4]!));
    if (style === 'crossed') {
      items.push(edge(footprint[0], footprint[2]));
      items.push(edge(footprint[1], footprint[3]));
    }
  }
  return items;
}
