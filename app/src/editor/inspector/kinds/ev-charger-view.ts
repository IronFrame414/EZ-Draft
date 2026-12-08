// EZD-671 (Q-0791; phase-58 EZD-671 "Inspector in the S06 and S03d style (Q-0705, Q-0790): Connection (Hard-wired,
// Receptacle), Receptacle and In-use cover (shown for Receptacle only), Volts, Output amps, Load management, Holster
// height"; vault/build/assumptions/EZD-671.md): what a selected EV charger's inspector shows and the one change each of
// its edits makes (one undo step). Its words are the inspector's own (inspector-fields messages), so this file is
// imported only by the inspector, not by the plan marks (electrical/ev-charger.ts). Pure.
import {
  EV_CONNECTIONS,
  EV_LOAD_MANAGEMENT,
  EV_RECEPTACLE_RATINGS,
  formatLength,
  parseLength,
  parseStoredObject,
  type EvConnection,
  type EvLoadManagement,
  type EvReceptacleRating,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../../server/messages/catalog';
import type { Change, Objects } from '../../model/patches';
import { sameId } from '../../shared/ids';

export function storedEvCharger(objects: Objects, id: string) {
  for (const [k, v] of objects)
    if (sameId(k, id))
      return v.type === 'device' &&
        (v.data as { attributes?: { kind?: unknown } }).attributes?.kind === 'ev_charger'
        ? ([k, v] as const)
        : null;
  return null;
}

export type EvChargerView = {
  connection: EvConnection | null;
  receptacleRating: EvReceptacleRating | null;
  inUseCover: boolean | null;
  volts: 120 | 240 | null;
  /** Typed text: the amps as a number, '' when not given. */
  outputAmps: string;
  loadManagement: EvLoadManagement | null;
  /** Typed text: the holster height as a length, '' when not given. */
  holsterHeight: string;
};

const oneOf = <T extends string | number>(list: readonly T[], v: unknown): T | null =>
  (list as readonly unknown[]).includes(v) ? (v as T) : null;

/** One selected EV charger's fields, or null when the id is not an EV charger. */
export function evChargerView(objects: Objects, id: string): EvChargerView | null {
  const stored = storedEvCharger(objects, id);
  if (stored === null) return null;
  const a = (stored[1].data as { attributes: Record<string, unknown> }).attributes;
  const amps = a.outputAmps;
  const holster = a.holsterHeight;
  return {
    connection: oneOf(EV_CONNECTIONS, a.connection),
    receptacleRating: oneOf(EV_RECEPTACLE_RATINGS, a.receptacleRating),
    inUseCover: typeof a.inUseCover === 'boolean' ? a.inUseCover : null,
    volts: oneOf([120, 240] as const, a.volts),
    outputAmps: typeof amps === 'number' && amps > 0 ? String(amps) : '',
    loadManagement: oneOf(EV_LOAD_MANAGEMENT, a.loadManagement),
    holsterHeight: typeof holster === 'number' && holster > 0 ? formatLength(holster, 16) : '',
  };
}

export type EvChargerEdit =
  | { field: 'connection'; value: EvConnection | null }
  | { field: 'receptacleRating'; value: EvReceptacleRating | null }
  | { field: 'inUseCover'; value: boolean | null }
  | { field: 'volts'; value: 120 | 240 | null }
  | { field: 'loadManagement'; value: EvLoadManagement | null }
  | { field: 'outputAmps'; text: string }
  | { field: 'holsterHeight'; text: string };

export type EvChargerEditResult =
  { ok: true; change: Change } | { ok: false; messageKey: MessageKey };

const FAILED = {
  ok: false as const,
  messageKey: 'office.inspector.ev_charger.edit_failed' as MessageKey,
};

/**
 * The one change an inspector edit makes. A cleared field is stored as null. Output amps is a number above 0; holster
 * height a length above 0. Changing Connection keeps the Receptacle and In-use cover values (they show again when it
 * is back to Receptacle; vault/build/assumptions/EZD-671.md Open "Hard-wired keeps the receptacle values").
 */
export function evChargerEdit(
  objects: Objects,
  id: string,
  edit: EvChargerEdit,
): EvChargerEditResult {
  const stored = storedEvCharger(objects, id);
  if (stored === null) return FAILED;
  let value: unknown;
  if ('text' in edit) {
    const t = edit.text.trim();
    if (t === '') value = null;
    else if (edit.field === 'outputAmps') {
      const n = Number(t.replace(/\s*a$/i, ''));
      if (!Number.isFinite(n) || !(n > 0))
        return { ok: false, messageKey: 'office.inspector.ev_charger.amps_refused' };
      value = n;
    } else {
      const r = parseLength(t, 'positive');
      if (!r.ok) return { ok: false, messageKey: 'office.length.refused' };
      value = r.inches;
    }
  } else value = edit.value;
  const [key, v] = stored;
  const data = v.data as { attributes: Record<string, unknown> };
  const next = { ...v.data, attributes: { ...data.attributes, [edit.field]: value } };
  const ok = parseStoredObject({
    id: key,
    type: 'device',
    schema_version: v.schemaVersion,
    data: next,
  });
  if (!ok.ok) return FAILED;
  return { ok: true, change: { id: key, value: { ...v, data: next } } };
}
