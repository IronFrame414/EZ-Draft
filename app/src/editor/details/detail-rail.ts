// EZD-801 (S10 Layout "rail shows Detail active and no Catalog button"; board S10Detail rail; vault/build/assumptions/
// EZD-801.md Settled "Rail"): the detail editor's rail is the standard rail with the Detail tool (frame_inspect, the
// company's Detail callout key, X by default) last in the top group and pressed. Pure; no React.
import type { RailTool } from '../../components/shell/rail-types';
import {
  CABINETS_RAIL_TOOL,
  COUNTERTOPS_RAIL_TOOL,
  DRAWING_RAIL_TOOLS,
  ELECTRICAL_RAIL_TOOL,
  MEASURE_RAIL_TOOL,
} from '../tools/tool-defs';

/** The Detail tool: the shortcut command `detail-callout` (lib/defaults/shortcuts.ts), so the rail shows its key. */
export const DETAIL_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'detail-callout',
  icon: 'frame_inspect',
  label: 'office.tool.detail_callout',
  shortcut: 'X',
};

// The plan editor's Select tool (selection-controller.ts SELECT_RAIL_TOOL), named here so this page does not load
// the selection controller.
const SELECT: RailTool = {
  kind: 'tool',
  id: 'select',
  icon: 'arrow_selector_tool',
  label: 'office.tool.select',
  shortcut: 'V',
};

/** The rail's top group: the plan rail's order (Cabinets, Countertops and Electrical after Window), then Detail. */
export function detailRailTools(): RailTool[] {
  const i = DRAWING_RAIL_TOOLS.findIndex((t) => t.id === 'window');
  return [
    SELECT,
    ...DRAWING_RAIL_TOOLS.slice(0, i + 1),
    CABINETS_RAIL_TOOL,
    COUNTERTOPS_RAIL_TOOL,
    ELECTRICAL_RAIL_TOOL,
    ...DRAWING_RAIL_TOOLS.slice(i + 1),
    MEASURE_RAIL_TOOL,
    DETAIL_RAIL_TOOL,
  ];
}

/**
 * The rail's bottom group, as on the plan rail and board S10Detail: Check above Help, each with the company's key
 * (04 Tool rail "Check | Shift+C | Every editor tab", "Help | ? | Every editor tab"). The same buttons as the plan
 * rail's checkRailTool and helpRailTool (tools/DrawingRail.tsx), named here because DrawingRail imports this file.
 */
export function detailRailBottom(keys: { check?: string; help?: string }): RailTool[] {
  return [
    { kind: 'tool', id: 'check', icon: 'rule', label: 'office.tool.check', shortcut: keys.check },
    { kind: 'tool', id: 'help', icon: 'help', label: 'office.tool.help', shortcut: keys.help },
  ];
}

/**
 * Where a rail press goes: the Detail tool stays; any other tool returns to the Plan tab with that tool on, and Check
 * and Help return to the Plan tab, which runs the code check or opens Help there (use-detail-tool.ts).
 */
export function railTarget(projectId: string, id: string): string | null {
  if (id === DETAIL_RAIL_TOOL.id) return null;
  return `/projects/${projectId}?tool=${encodeURIComponent(id)}`;
}

/** The detail page of a detail, or the detail editor's Empty state (`new`). */
export function detailHref(projectId: string, detailId: string | null): string {
  return `/projects/${projectId}/details/${detailId ?? 'new'}`;
}

// The last detail opened on this device, per project (Settled "X opens Detail mode on the last opened detail").
const LAST_KEY = (projectId: string) => `ezdraft.detail.last.${projectId}`;

export function readLastDetail(projectId: string): string | null {
  try {
    return globalThis.localStorage?.getItem(LAST_KEY(projectId)) ?? null;
  } catch {
    return null;
  }
}

export function writeLastDetail(projectId: string, detailId: string): void {
  try {
    globalThis.localStorage?.setItem(LAST_KEY(projectId), detailId);
  } catch {
    /* storage refused (private mode): X opens the Empty state */
  }
}

/**
 * EZD-811 (S03 Detail callout; Settled "X on the plan both places a callout (S03) and opens the editor (S10)"): what a
 * plan press with the Detail callout tool asks of the detail page: a bubble at one point or a section line between
 * two, on a level. The callout is stored with its detail when New detail's Create makes it (Open row "Callout and
 * detail are stored together"), so the plan only passes it on the address.
 */
export type CalloutRequest = {
  kind: 'bubble' | 'section';
  points: readonly { x: number; y: number }[];
  level: string;
  /**
   * EZD-2035 (Q-0914 "B"): a section drawn on an elevation names the wall face; its points are then the distance
   * along the wall and the height above the floor (detail_callout `attributes.elevation`).
   */
  elevation?: { wallId: string; side: 'left' | 'right' };
};

const num = (v: number) => String(Math.round(v * 1e4) / 1e4);

/** The detail editor's New detail for a plan callout: `details/new?callout=<kind>&at=x,y[,x,y]&level=<id>`. */
export function calloutHref(projectId: string, r: CalloutRequest): string {
  const at = r.points.flatMap((p) => [num(p.x), num(p.y)]).join(',');
  const q = new URLSearchParams({ callout: r.kind, at, level: r.level });
  // EZD-2035: an elevation section adds its wall face (`&wall=<id>&side=left|right`).
  if (r.elevation !== undefined) {
    q.set('wall', r.elevation.wallId);
    q.set('side', r.elevation.side);
  }
  return `${detailHref(projectId, null)}?${q.toString()}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The plan callout an address asks for, or null when it asks for none or asks wrongly. */
export function calloutRequestOf(search: string): CalloutRequest | null {
  const q = new URLSearchParams(search);
  const kind = q.get('callout');
  const level = q.get('level');
  const at = q.get('at');
  if ((kind !== 'bubble' && kind !== 'section') || level === null || !UUID.test(level) || at === null)
    return null;
  const vs = at.split(',').map(Number);
  if (vs.length !== (kind === 'bubble' ? 2 : 4) || vs.some((v) => !Number.isFinite(v))) return null;
  const points = [];
  for (let i = 0; i < vs.length; i += 2) points.push({ x: vs[i]!, y: vs[i + 1]! });
  const wall = q.get('wall');
  const side = q.get('side');
  if (wall === null && side === null) return { kind, points, level: level.toLowerCase() };
  // EZD-2035: an elevation callout is a section on a wall face; anything else is asked wrongly.
  if (kind !== 'section' || wall === null || !UUID.test(wall) || (side !== 'left' && side !== 'right')) return null;
  return { kind, points, level: level.toLowerCase(), elevation: { wallId: wall.toLowerCase(), side } };
}
