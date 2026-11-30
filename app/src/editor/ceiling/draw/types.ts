// EZD-1917 (editor plan 5.3 "ceiling/draw/ beams.ts, act-grid.ts, zones.ts, shapes.ts, tags.ts, troffers.ts (rcpList
// maps them)"; S05 Layout "Canvas: RCP drawing"): one ceiling item kind's part of the RCP drawing list. A drawer is a
// file `ceiling/draw/<name>.ts` exporting `drawer: CeilingDrawer`; `index.generated.ts` lists every such file
// (app/tools/gen-registry.mjs), sorted by `order`, and rcpList (../rcp-list.ts) adds each drawer's items after the
// floor list's, in that order. Shared helpers live in `parts/`, which the script does not list.
import type { DrawingItem, Point } from '@ezdraft/geometry';
import type { Objects } from '../../model/patches';

/**
 * EZD-515: what the RCP checks need from company settings. `fanClearance` null is Not set (no fan check). EZD-511:
 * `actMinShare` is the Defaults "ACT minimum border" as a share of the tile; absent is half a tile.
 */
export type RcpChecks = { fanClearance: number | null; actMinShare?: number };

/** What rcpList works out once from the floor list and hands every drawer. */
export type DrawContext = {
  readonly objects: Objects;
  readonly level: string;
  /** The ids (lower case) of the rooms the floor list shows. */
  readonly rooms: ReadonlySet<string>;
  readonly checks: RcpChecks;
  /** EZD-511: the Defaults "ACT minimum border" as a share of the tile (half a tile when not set). */
  readonly actMinShare: number;
  /** EZD-515: the ids (lower case) of the flagged ceiling items. */
  readonly flagged: ReadonlySet<string>;
  /** EZD-511: each ACT room light's troffer items, by the light's id (lower case). */
  readonly troffers: ReadonlyMap<string, DrawingItem[]>;
  /** EZD-511: the lights the floor list holds, so their troffers draw (the phase view may hide one). */
  readonly trofferShown: ReadonlySet<string>;
  /** EZD-510: the corners of the zone being drawn. */
  readonly zoneDraft: readonly Point[];
  /** EZD-513: the corners of the soffit, tray, coffer or crown being drawn. */
  readonly shapeDraft: readonly Point[];
  /** EZD-509: the cans auto-layout is showing. */
  readonly cansDraft: readonly Point[];
};

export type CeilingDrawer = {
  /** Unique, the file's name. */
  readonly id: string;
  /** Lower first: the order rcpList drew the kinds in before EZD-1917 (ridge 100 ... auto-layout preview 900). */
  readonly order: number;
  readonly draw: (ctx: DrawContext) => DrawingItem[];
};
