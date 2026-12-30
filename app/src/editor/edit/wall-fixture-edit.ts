// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -5; vault/build/assumptions/EZD-2044.md): one shower head or shower
// handle as the inspector shows it (its mounting height, and whether its wall is gone) and the change that sets its
// height. Pure: no React, no DOM.
// EZD-3050 (ticket "the wall fixtures that already exist with set heights, shower head and shower handle
// (WALL_FIXTURE_HEIGHTS_IN), placed through wall-fixture-edit.ts"): one placed on a wall face at an offset, the
// Elevation's Plumbing tool's placement.
import {
  CURRENT_SCHEMA_VERSION,
  formatLength,
  isWallFixtureKind,
  parseLength,
  parseStoredObject,
  placeWallFixture,
  WALL_FIXTURE_HEIGHTS_IN,
  type ObjectStatus,
  type WallFixtureKind,
  type WallObject,
} from '@ezdraft/geometry';
import { FIXTURE_DEFAULT_SIZES, newFixtureData } from '../tools/fixture-geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MessageKey } from '../../server/messages/catalog';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';

export type WallFixtureView = {
  id: string;
  kind: WallFixtureKind;
  /** The mounting height as the field shows it (e.g. 6'-8"); absent heights read as the kind's start. */
  height: string;
  /** True when its wall was deleted (hostWallId null). */
  flagged: boolean;
};

type Attrs = { kind?: unknown; height?: unknown };
type Geometry = { hostWallId?: unknown };

function find(objects: Objects, id: string): { id: string; value: ObjectValue } | null {
  const key = idKey(id);
  for (const [k, v] of objects) if (idKey(k) === key) return { id: k, value: v };
  return null;
}

/** The view of one shower head or handle, or null when the id names anything else. */
export function wallFixtureView(objects: Objects, id: string): WallFixtureView | null {
  const o = find(objects, id);
  if (o === null || o.value.type !== 'fixture') return null;
  const data = o.value.data as { attributes?: Attrs; geometry?: Geometry };
  const kind = data.attributes?.kind;
  if (typeof kind !== 'string' || !isWallFixtureKind(kind)) return null;
  const h = data.attributes?.height;
  const height = typeof h === 'number' && h > 0 ? h : WALL_FIXTURE_HEIGHTS_IN[kind];
  return {
    id: o.id,
    kind,
    height: formatLength(height, 16),
    flagged: data.geometry?.hostWallId === null,
  };
}

/** The change that sets its height from the typed text (one undo step), or the message when the text is refused. */
export function wallFixtureHeightEdit(
  objects: Objects,
  id: string,
  text: string,
): { ok: true; change: Change } | { ok: false; messageKey: MessageKey } {
  const o = find(objects, id);
  if (o === null || wallFixtureView(objects, id) === null)
    return { ok: false, messageKey: 'office.fixtures.wall_fixture_invalid' };
  const r = parseLength(text.trim(), 'positive');
  if (!r.ok) return { ok: false, messageKey: 'office.length.refused' };
  const data = o.value.data as { attributes: Record<string, unknown> };
  const next = { ...o.value.data, attributes: { ...data.attributes, height: r.inches } };
  const parsed = parseStoredObject({
    id: o.id,
    type: 'fixture',
    schema_version: o.value.schemaVersion,
    data: next,
  });
  if (!parsed.ok) return { ok: false, messageKey: 'office.length.refused' };
  return {
    ok: true,
    change: { id: o.id, value: { type: 'fixture', schemaVersion: o.value.schemaVersion, data: next } },
  };
}

/**
 * EZD-3050: a new shower head or handle on wall `wallId`'s `side` face, centred `offset` inches from the wall's start
 * (kept between the wall's ends, as the Plan's placement keeps it), at the kind's height (WALL_FIXTURE_HEIGHTS_IN), as
 * one change. The wall's level is the fixture's. Null when the wall is not in the model or has no length.
 */
export function wallFixtureAtOffset(input: {
  objects: Objects;
  wallId: string;
  side: 'left' | 'right';
  offset: number;
  kind: WallFixtureKind;
  newId: () => string;
  status: ObjectStatus;
}): Change | null {
  if (!isWallFixtureKind(input.kind) || !Number.isFinite(input.offset)) return null;
  const o = find(input.objects, input.wallId);
  if (o === null || o.value.type !== 'wall') return null;
  const wall = parseStoredObject({ id: o.id, type: 'wall', schema_version: o.value.schemaVersion, data: o.value.data });
  if (!wall.ok || wall.object.type !== 'wall') return null;
  const w = wall.object as WallObject;
  const { start, end } = w.data.geometry;
  const L = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(L > 0)) return null;
  const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  // A point 1" off the wall's line on the side asked for: placeWallFixture seats the fixture on that side's face.
  const n = input.side === 'left' ? 1 : -1;
  const at = {
    x: start.x + d.x * input.offset - d.y * n,
    y: start.y + d.y * input.offset + d.x * n,
  };
  const size = FIXTURE_DEFAULT_SIZES[input.kind];
  const base = newFixtureData({
    kind: input.kind,
    center: at,
    facing: 'down',
    width: size.width,
    depth: size.depth,
    status: input.status,
    level: w.data.level,
  });
  const data = placeWallFixture({
    data: { ...base, attributes: { ...base.attributes, height: WALL_FIXTURE_HEIGHTS_IN[input.kind] } },
    at,
    objects: [w],
    captureIn: Number.POSITIVE_INFINITY,
  });
  if (data === null) return null;
  const id = input.newId();
  const parsed = parseStoredObject({ id, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'fixture',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
