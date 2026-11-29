// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -5; vault/build/assumptions/EZD-2044.md): one shower head or shower
// handle as the inspector shows it (its mounting height, and whether its wall is gone) and the change that sets its
// height. Pure: no React, no DOM.
import {
  formatLength,
  isWallFixtureKind,
  parseLength,
  parseStoredObject,
  WALL_FIXTURE_HEIGHTS_IN,
  type WallFixtureKind,
} from '@ezdraft/geometry';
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
