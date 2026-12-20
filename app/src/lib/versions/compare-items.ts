// EZD-3092 (2.5D build spec "Versions": "added, removed and moved items are listed"; AC-EZD-3092-3): the versions
// panel's compare list. Four groups in this order, Added, Removed, Moved, Changed, each with its items and their
// names. An added or moved item is named from the working copy, a removed or changed one from the open version. The
// names read the stored values raw (no parse), as the conflict list does: a wall or opening by its number, a room or
// cabinet run by its name, a cabinet by its code, a device by its kind (vault/build/assumptions/EZD-3092.md).
import type { MessageKey } from '../../server/messages/catalog';
import type { MessageParams } from '../messages/types';
import type { ObjectValue } from '../outbox/model-api';
import type { VersionCompare } from './version-compare';

export type ItemName = { key: MessageKey; params?: MessageParams } | { text: string };

export type CompareKind = 'added' | 'removed' | 'moved' | 'changed';

export const COMPARE_KINDS: readonly CompareKind[] = ['added', 'removed', 'moved', 'changed'];

export type CompareItem = { readonly id: string; readonly kind: CompareKind; readonly name: ItemName };

export type CompareGroup = { readonly kind: CompareKind; readonly items: readonly CompareItem[] };

type Objects = ReadonlyMap<string, ObjectValue>;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const CABINET_MEMBERS: ReadonlySet<string> = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
]);

const numbered = (n: unknown, key: MessageKey, unnumbered: MessageKey): ItemName =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0
    ? { key, params: { number: n } }
    : { key: unnumbered };

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export function itemName(value: ObjectValue | undefined): ItemName {
  if (value === undefined || !isRecord(value.data)) return { key: 'office.versions.item.other' };
  const a = isRecord(value.data.attributes) ? value.data.attributes : {};
  switch (value.type) {
    case 'wall':
      return numbered(a.number, 'office.versions.item.wall', 'office.versions.item.wall_unnumbered');
    case 'opening':
      if (a.kind === 'door' || a.kind === 'garage_door')
        return numbered(a.number, 'office.versions.item.door', 'office.versions.item.door_unnumbered');
      if (a.kind === 'window')
        return numbered(a.number, 'office.versions.item.window', 'office.versions.item.window_unnumbered');
      return { key: 'office.versions.item.opening' };
    case 'room': {
      const name = text(a.name);
      return name === null ? { key: 'office.versions.item.room' } : { text: name };
    }
    case 'cabinet_run': {
      const name = text(a.name);
      return name === null ? { key: 'office.versions.item.cabinet_run' } : { text: name };
    }
    case 'device': {
      const kind = typeof a.kind === 'string' ? a.kind : '';
      if (kind.startsWith('receptacle')) return { key: 'office.versions.item.receptacle' };
      if (kind.startsWith('switch')) return { key: 'office.versions.item.switch' };
      return { key: 'office.versions.item.device' };
    }
    case 'fixture':
      return { key: 'office.versions.item.fixture' };
    default: {
      if (!CABINET_MEMBERS.has(value.type)) return { key: 'office.versions.item.other' };
      const code = text(a.code);
      return code === null
        ? { key: 'office.versions.item.cabinet' }
        : { key: 'office.versions.item.cabinet_code', params: { code } };
    }
  }
}

function lookup(objects: Objects | null): (id: string) => ObjectValue | undefined {
  const byKey = new Map<string, ObjectValue>();
  for (const [id, v] of objects ?? []) byKey.set(id.toLowerCase(), v);
  return (id) => byKey.get(id.toLowerCase());
}

export function compareGroups(
  diff: VersionCompare,
  old: Objects | null,
  working: Objects | null,
): CompareGroup[] {
  const inOld = lookup(old);
  const inWorking = lookup(working);
  return COMPARE_KINDS.map((kind) => ({
    kind,
    items: diff[kind].map((id) => ({
      id,
      kind,
      name: itemName(kind === 'added' || kind === 'moved' ? inWorking(id) : inOld(id)),
    })),
  }));
}
