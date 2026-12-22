// EZD-668 (Q-0791; phase-58 EZD-668 "Inspector ...: Serves (set by clicking an air handler or condenser (EZD-731) or a
// fixture after choosing Serves; it names the served object), Lockable, height"; vault/build/assumptions/EZD-668.md
// Settled "What a disconnect may serve": "An air handler or condenser (EZD-731), a fixture, or an EV charger (EZD-671
// adds it to the pick). One object per disconnect; a dangling id reads as serving nothing"): a disconnect's own edits
// and what a Serves click picks (serves-pick-tool.ts takes the click). Each edit is one change, so one undo step. Pure: no React, no DOM.
import {
  fixtureOutline,
  parseStoredObject,
  pointInRing,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { sameId } from '../shared/ids';
import { evChargerBox, EV_BOX_IN } from './ev-charger';

/** What a disconnect may serve here: a fixture, an air handler or condenser, or (EZD-671) an EV charger. */
export type ServedObject =
  | Extract<ModelObject, { type: 'fixture' }>
  | Extract<ModelObject, { type: 'hvac' }>
  | Extract<ModelObject, { type: 'device' }>;

/**
 * True for an object a disconnect may serve (Settled "What a disconnect may serve"). EZD-671 (phase-58 EZD-671 "A
 * Disconnect's Serves (EZD-668) may pick an EV charger"): and an EV charger.
 */
export const isDisconnectServable = (o: ModelObject): o is ServedObject =>
  o.type === 'fixture' ||
  (o.type === 'hvac' &&
    (o.data.attributes.kind === 'air_handler' || o.data.attributes.kind === 'condenser')) ||
  (o.type === 'device' && o.data.attributes.kind === 'ev_charger');

export function parsedAll(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

export function storedDisconnect(objects: Objects, id: string) {
  for (const [k, v] of objects)
    if (sameId(k, id))
      return v.type === 'device' &&
        (v.data as { attributes?: { kind?: unknown } }).attributes?.kind === 'disconnect'
        ? ([k, v] as const)
        : null;
  return null;
}

export type DisconnectPatch = { servesObjectId?: string | null; lockable?: boolean | null };

/** The one change that sets the disconnect's Serves or Lockable, or null when the id is not a disconnect. */
export function disconnectChange(
  objects: Objects,
  id: string,
  patch: DisconnectPatch,
): Change | null {
  const stored = storedDisconnect(objects, id);
  if (stored === null) return null;
  const [key, value] = stored;
  const data = value.data as { attributes: Record<string, unknown> };
  const next = { ...value.data, attributes: { ...data.attributes, ...patch } };
  const ok = parseStoredObject({
    id: key,
    type: 'device',
    schema_version: value.schemaVersion,
    data: next,
  });
  if (!ok.ok) return null;
  return { id: key, value: { ...value, data: next } };
}

/**
 * The object a Serves click at `p` picks on `level`: the smallest fixture, air handler, condenser or (EZD-671) EV
 * charger box holding it.
 */
export function servedTargetAt(objects: Objects, p: Point, level: string): ServedObject | null {
  let best: ServedObject | null = null;
  let bestArea = Infinity;
  const all = parsedAll(objects);
  for (const o of all) {
    if (!isDisconnectServable(o) || !sameId(o.data.level, level)) continue;
    // EZD-671: an EV charger is picked by its plan box.
    const ring = o.type === 'device' ? (evChargerBox(all, o)?.ring ?? null) : fixtureOutline(o.data);
    if (ring === null || !pointInRing(p, ring)) continue;
    const area =
      o.type === 'device'
        ? EV_BOX_IN.width * EV_BOX_IN.depth
        : o.data.attributes.width * o.data.attributes.depth;
    if (area < bestArea) {
      best = o;
      bestArea = area;
    }
  }
  return best;
}
