// EZD-3153 (2.5D build spec "Starting a model" item 2: after the detected layout is confirmed "The user then sets
// wall heights"; decision "Spec Q3. Layout import"; AC-EZD-3153-2): the Wall heights step Plan opens with after a
// layout import's Confirm. One height for all the walls, and a height of its own for any one wall, each typed in feet
// and inches (the shared length reader) and each one model edit, so one Undo takes it back. The walls are those of the
// project's first floor, where the import put them (vault/build/assumptions/EZD-3153.md). No React, no DOM.
import {
  objectNumber,
  parseLength,
  parseStoredObject,
  setWallHeight,
  type WallObject,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change, Objects } from '../model/patches';

export type WallHeightRow = { id: string; number: number; height: number };

const parsed = (objects: Objects) => {
  const out = [];
  for (const [id, v] of objects) {
    const p = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (p.ok) out.push(p.object);
  }
  return out;
};

/** The first floor's walls, by wall number (a wall not yet numbered by the server goes last, by id). */
export function wallHeightRows(objects: Objects): WallHeightRow[] {
  const all = parsed(objects);
  const floor = all
    .flatMap((o) => (o.type === 'floor' ? [o] : []))
    .sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))[0];
  const level = floor?.id.toLowerCase() ?? null;
  const walls = all.filter(
    (o): o is WallObject =>
      o.type === 'wall' && (level === null || o.data.level.toLowerCase() === level),
  );
  const rows = walls.map((w) => ({ wall: w, n: objectNumber(w) }));
  rows.sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || a.wall.id.localeCompare(b.wall.id));
  return rows.map((r, i) => ({
    id: r.wall.id,
    number: r.n ?? i + 1,
    height: r.wall.data.attributes.height,
  }));
}

export type HeightRead = { ok: true; inches: number } | { ok: false; messageKey: MessageKey };

/** A typed wall height: feet and inches, above 0. */
export function readWallHeight(text: string): HeightRead {
  const r = parseLength(text, 'positive');
  return r.ok ? { ok: true, inches: r.inches } : { ok: false, messageKey: r.messageKey };
}

function heightChanges(objects: Objects, ids: readonly string[], inches: number): Change[] | null {
  const want = new Set(ids);
  const changes: Change[] = [];
  for (const [id, v] of objects) {
    if (!want.has(id) || v.type !== 'wall') continue;
    const p = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!p.ok || p.object.type !== 'wall') continue;
    if (p.object.data.attributes.height === inches) continue;
    const r = setWallHeight(p.object, inches);
    if (!r.ok) return null;
    changes.push({ id, value: { ...v, data: r.wall.data as unknown as Record<string, unknown> } });
  }
  return changes;
}

export type HeightApplied = { ok: true; changed: number } | { ok: false; messageKey: MessageKey };

/**
 * Sets these walls to the typed height as one model edit (one undo step); a refused value changes nothing. Walls
 * already at that height are left as they are.
 */
export function applyWallHeights(
  store: ModelStore,
  ids: readonly string[],
  text: string,
): HeightApplied {
  const read = readWallHeight(text);
  if (!read.ok) return read;
  const changes = heightChanges(store.getState().objects, ids, read.inches);
  if (changes === null) return { ok: false, messageKey: 'office.length.refused' };
  store.applyEdit(changes);
  return { ok: true, changed: changes.length };
}
