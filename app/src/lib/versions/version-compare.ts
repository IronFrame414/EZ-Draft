// EZD-3092 (2.5D build spec "Versions": "Two versions can be compared: added, removed and moved items are listed and
// highlighted in Plan"; AC-EZD-3092-1): the version compare, by object id. It splits version-diff.ts's changed list
// in two: an object in both versions whose position differs and nothing else is moved; one with any other difference
// stays changed. Every id is in exactly one list. versionDiff itself is unchanged, so its other readers (the cleanup
// summary, the scope PDF tints, the tile sign-off) keep counting a moved object as changed.
// - Position is the object's stored `geometry`: its points, and for a hosted object its host and place on the host
//   (an opening's hostWallId and center, a cabinet run's hostWallId and start). Nothing outside `geometry` counts.
// - A cabinet run whose only difference is members added to it or removed from it is not listed: the added or
//   removed member is (vault/build/assumptions/EZD-3092.md).
import type { ObjectValue } from '../outbox/model-api';
import { same, sameObject, versionDiff, type VersionDiff } from './version-diff';

const idKey = (id: string): string => id.toLowerCase();

type Objects = ReadonlyMap<string, ObjectValue>;

export type VersionCompare = VersionDiff & { readonly moved: readonly string[] };

export const NO_COMPARE: VersionCompare = Object.freeze({
  changed: Object.freeze([]) as readonly string[],
  removed: Object.freeze([]) as readonly string[],
  added: Object.freeze([]) as readonly string[],
  moved: Object.freeze([]) as readonly string[],
});

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function withoutGeometry(data: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...data };
  delete rest.geometry;
  return rest;
}

// Same type, same schema version and the same data outside `geometry`.
export function onlyPositionDiffers(a: ObjectValue, b: ObjectValue): boolean {
  return (
    a.type === b.type &&
    a.schemaVersion === b.schemaVersion &&
    !same(a.data.geometry, b.data.geometry) &&
    same(withoutGeometry(a.data), withoutGeometry(b.data))
  );
}

// A cabinet run with the members in `gone` (added or removed since) taken out of its rows.
function runWithout(v: ObjectValue, gone: ReadonlySet<string>): ObjectValue {
  const attributes = v.data.attributes;
  if (v.type !== 'cabinet_run' || !isRecord(attributes)) return v;
  const keep = (row: unknown) =>
    Array.isArray(row)
      ? row.filter((id) => typeof id !== 'string' || !gone.has(idKey(id)))
      : row;
  return {
    ...v,
    data: {
      ...v.data,
      attributes: { ...attributes, base: keep(attributes.base), upper: keep(attributes.upper) },
    },
  };
}

// Ids are listed as the old version spells them (changed, moved, removed) or as the working copy does (added).
export function compareVersions(old: Objects, working: Objects): VersionCompare {
  const d = versionDiff(old, working);
  const work = new Map<string, ObjectValue>();
  for (const [id, v] of working) work.set(idKey(id), v);
  const gone = new Set([...d.added, ...d.removed].map(idKey));
  const changed: string[] = [];
  const moved: string[] = [];
  for (const id of d.changed) {
    const a = runWithout(old.get(id)!, gone);
    const b = runWithout(work.get(idKey(id))!, gone);
    if (sameObject(a, b)) continue;
    if (onlyPositionDiffers(a, b)) moved.push(id);
    else changed.push(id);
  }
  return { changed, removed: d.removed, added: d.added, moved };
}
