// EZD-734 (Q-0179; Q-0782; AC-EZD-734-1 "A signed-off layout shows who signed and when", AC-EZD-734-2 "A changed
// layout needs a new sign-off"; vault/build/assumptions/EZD-734.md Settled rows): the tile layout's client sign-off as
// the office sees it. The sign-off is the client's Approve of a send whose shared sheets hold a tile layout sheet
// (A7.0, A7.1 ... for further floors). Its status is signed (who and when) or changed: the approved version's
// tile_layout objects, with their host rooms and walls, compared by object id and data with the working copy (the
// EZD-139 rule, version-diff.ts). A change does not block issue or sends. Shared by the server and the browser; no
// React.
import type { ObjectValue } from '../outbox/model-api';
import type { StoredObject } from '../versions/cleanup';
import { versionDiff } from '../versions/version-diff';

/** A tile layout sheet number: A-5, or A-5.1 ... for further floors (EZD-738; EZD-3075a new numbers). */
export const TILE_SHEET_NUMBER = /^A-5(?:\.[1-9]\d*)?$/;

export const isTileSheet = (number: string): boolean => TILE_SHEET_NUMBER.test(number);

/** The tile layout's sign-off: who signed, when (ISO) and in which time zone, and whether the layout changed since. */
export type TileSignoff = { printedName: string; approvedAt: string; timeZone: string; changed: boolean };

/** The approval record as project_selection_offers answers it (`tileSignoff`), or null. */
export type TileSignoffRecord = { printedName: string; approvedAt: string; timeZone: string; modelVersionId: string };

export function toTileSignoffRecord(raw: unknown): TileSignoffRecord | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.printedName !== 'string' || r.printedName === '') return null;
  if (typeof r.approvedAt !== 'string' || Number.isNaN(Date.parse(r.approvedAt))) return null;
  if (typeof r.modelVersionId !== 'string') return null;
  return {
    printedName: r.printedName,
    approvedAt: r.approvedAt,
    timeZone: typeof r.timeZone === 'string' ? r.timeZone : 'America/New_York',
    modelVersionId: r.modelVersionId,
  };
}

const lower = (s: string) => s.toLowerCase();

// The room or wall a tile layout sits on, or null when its data holds neither.
function hostId(o: StoredObject): string | null {
  const host = (o.data as { geometry?: { host?: { roomId?: unknown; wallId?: unknown } } } | null)?.geometry?.host;
  if (typeof host?.roomId === 'string') return host.roomId;
  if (typeof host?.wallId === 'string') return host.wallId;
  return null;
}

/** The ids the sign-off covers: every tile layout on either side, and each one's host room or wall. */
export function tileSignoffIds(...sides: readonly (readonly StoredObject[])[]): Set<string> {
  const ids = new Set<string>();
  for (const side of sides) {
    for (const o of side) {
      if (o.type !== 'tile_layout') continue;
      ids.add(lower(o.id));
      const h = hostId(o);
      if (h !== null) ids.add(lower(h));
    }
  }
  return ids;
}

function covered(objects: readonly StoredObject[], ids: ReadonlySet<string>): Map<string, ObjectValue> {
  const m = new Map<string, ObjectValue>();
  for (const o of objects) {
    if (!ids.has(lower(o.id))) continue;
    m.set(o.id, { type: o.type, schemaVersion: o.schema_version, data: (o.data ?? {}) as Record<string, unknown> });
  }
  return m;
}

/**
 * Whether the tile layout changed since the approved version: a tile layout or a host room or wall added, removed or
 * with different data. `working` may hold any objects; only the covered ones count.
 */
export function tileLayoutChanged(approved: readonly StoredObject[], working: readonly StoredObject[]): boolean {
  const ids = tileSignoffIds(approved, working);
  const d = versionDiff(covered(approved, ids), covered(working, ids));
  return d.changed.length + d.removed.length + d.added.length > 0;
}

/** "Mon D, YYYY" in the client's time zone (the zone their device gave at Approve). */
export function signoffDate(iso: string, timeZone: string): string {
  const fmt = (tz: string | undefined) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz }).format(
      new Date(iso),
    );
  try {
    return fmt(timeZone);
  } catch {
    return fmt('America/New_York');
  }
}
