// EZD-708a (S05 Purpose "produce the reflected ceiling plan (RCP) for the permit set (sheet A6.0)"; phase-07
// EZD-708a "A6.0 from the RCP"): the RCP drawing list, moved out of rcp.ts so the sheet worker and the PDF export job
// draw A6.0 from the same list the editor shows (R7) without the editor's panels and plan batches. rcp.ts re-exports
// everything here. The history of each piece is in rcp.ts's header.
// EZD-708a (Q-0780 "Supply diffusers, returns and exhaust fans on the RCP ... print on A6.0 when placed"): supply and
// return registers (hvac) are ceiling items, as the fan clearance check counts them (CEILING_HVAC_KINDS); an air
// handler or condenser stays a floor item.
// EZD-1917 (editor plan 5.3 "ceiling/draw/ ... (rcpList maps them)"): each ceiling item kind draws in its own file in
// draw/ (ridge, beams, framing, ACT grids, troffers, zones, shapes, tags, the auto-layout preview), listed by
// draw/index.generated.ts in the order rcpList drew them before. This file keeps the floor list's part, the flagged
// ids and the troffer swap, and re-exports every name it offered before.
import {
  fanClearanceWarnings,
  isOffCeiling,
  keepClearWarning,
  type DrawingItem,
  type DrawingList,
  type Point,
} from '@ezdraft/geometry';
import { levelModelObjects } from '../inspector/inspector-edits';
import type { Objects } from '../model/patches';
import { ceilingDrawers } from './draw/index.generated';
import { HALF_TILE } from './draw/parts/shared';
import { trofferItems } from './draw/troffers';
import type { RcpChecks } from './draw/types';

// EZD-507, EZD-708a: which objects sit on the ceiling, so are drawn on the RCP. EZD-3090a: moved here from
// lib/sheets/rcp-kinds.ts when the RCP sheet left the set (spec "Out of scope"); the Ceiling editor keeps them.
/** EZD-507: the device kinds that sit on the ceiling. */
export const RCP_DEVICE_KINDS: ReadonlySet<string> = new Set([
  'recessed_light',
  'ceiling_fan',
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'speaker',
  'camera',
  'wifi_ap',
]);

/** EZD-708a (Q-0780): the hvac kinds that sit on the ceiling. EZD-512: and the exhaust fan, when mounted `ceiling`. */
export const RCP_HVAC_KINDS: ReadonlySet<string> = new Set(['supply', 'return', 'exhaust_fan']);

// EZD-649 (Q-0779; vault/build/assumptions/EZD-649.md Settled "Where skylights are placed"): and the skylight.
const RCP_TYPES: ReadonlySet<string> = new Set(['wall', 'room', 'access', 'skylight']);

/** Whether an object of this type and data is drawn from the floor list onto the RCP. */
export function onRcp(type: string, data: unknown): boolean {
  if (RCP_TYPES.has(type)) return true;
  if (type !== 'device' && type !== 'hvac') return false;
  const kind = (data as { attributes?: { kind?: unknown } } | null)?.attributes?.kind;
  if (typeof kind !== 'string') return false;
  if (type === 'device') return RCP_DEVICE_KINDS.has(kind);
  // EZD-512 (vault/build/assumptions/EZD-512.md "only `ceiling` items draw on the RCP"): a register on the plan (no
  // mount, or `plan`) stays a floor item.
  const mount = (data as { attributes?: { mount?: unknown } }).attributes?.mount;
  return RCP_HVAC_KINDS.has(kind) && mount === 'ceiling';
}

/** The greyed floor plan's one colour (no spec value; vault/build/assumptions.md EZD-502). */
export const GREYED_FLOOR_TOKEN = '--ez-border';

export { dashes, RIDGE_DASH_IN, ZONE_LAYER } from './draw/parts/shared';
export { beamItems } from './draw/beams';
export {
  DIMMER_MARK_PT,
  DIMMER_SUB_PT,
  dimmerMark,
  ZONE_DASH_IN,
  ZONE_DRAFT_ID,
  zoneDraftItems,
  zoneItems,
  zoneLabelPoint,
} from './draw/zones';
export {
  AUTO_LAYOUT_DRAFT_ID,
  AUTO_LAYOUT_GHOST_RADIUS_IN,
  autoLayoutDraftItems,
} from './draw/auto-layout';
export { FRAMING_DASH_IN, framingItems, framingRepeats } from './draw/framing';
export { ACT_START_MARK_IN, actGridItems, clipToRing } from './draw/act-grid';
export { TROFFER_INSET_IN, trofferItems } from './draw/troffers';
export type { RcpChecks } from './draw/types';

export const NO_CHECKS: RcpChecks = { fanClearance: null };

/** EZD-515: the ids of the hosted ceiling items that are flagged: off any ceiling, or a fan closer than the clearance. */
export function flaggedCeilingIds(
  objects: Objects,
  level: string,
  checks: RcpChecks = NO_CHECKS,
): Set<string> {
  const out = new Set<string>();
  let hosted = false;
  for (const [, v] of objects)
    if (v.type === 'device' || v.type === 'access' || v.type === 'hvac') hosted = true;
  if (!hosted) return out;
  const all = levelModelObjects(objects, level);
  for (const o of all)
    // EZD-514: and a can on a known joist or beam.
    if (
      isOffCeiling(o, all) ||
      fanClearanceWarnings(o, all, checks.fanClearance).length > 0 ||
      keepClearWarning(o, all) !== null
    )
      out.add(o.id.toLowerCase());
  return out;
}

/**
 * The RCP drawing list: the floor list's wall, room, access and ceiling device items (dimensions left out), then each
 * registered drawer's items in order (draw/). EZD-515: a flagged ceiling item's items are on the flagged layer.
 */
export function rcpList(
  floor: DrawingList | null,
  objects: Objects,
  checks: RcpChecks = NO_CHECKS,
  // EZD-510: the corners of the zone being drawn.
  zoneDraft: readonly Point[] = [],
  // EZD-513: the corners of the soffit, tray, coffer or crown being drawn.
  shapeDraft: readonly Point[] = [],
  // EZD-509: the cans auto-layout is showing.
  cansDraft: readonly Point[] = [],
): DrawingList | null {
  if (floor === null) return null;
  const flagged = flaggedCeilingIds(objects, floor.level, checks);
  const actMinShare = checks.actMinShare ?? HALF_TILE;
  // EZD-511: a light in an ACT room draws as its troffer instead of the floor list's can.
  const troffers = trofferItems(objects, floor.level, actMinShare);
  const typeOf = new Map<string, string>();
  const kept = new Set<string>();
  for (const [id, v] of objects) {
    typeOf.set(id.toLowerCase(), v.type);
    if (onRcp(v.type, v.data)) kept.add(id.toLowerCase());
  }
  const items: DrawingItem[] = [];
  const rooms = new Set<string>();
  const trofferShown = new Set<string>();
  for (const item of floor.items) {
    const key = item.objectId.toLowerCase();
    const type = typeOf.get(key);
    if (type === undefined || !kept.has(key) || item.layer === 'dimensions') continue;
    // EZD-511: only lights the floor list holds (the phase view may hide one) draw as troffers.
    if (troffers.has(key)) {
      trofferShown.add(key);
      continue;
    }
    items.push(flagged.has(key) ? { ...item, layer: 'flagged' } : item);
    if (type === 'room') rooms.add(item.objectId.toLowerCase());
  }
  const ctx = {
    objects,
    level: floor.level,
    rooms,
    checks,
    actMinShare,
    flagged,
    troffers,
    trofferShown,
    zoneDraft,
    shapeDraft,
    cansDraft,
  };
  for (const drawer of ceilingDrawers) items.push(...drawer.draw(ctx));
  return { level: floor.level, items, omitted: [] };
}
