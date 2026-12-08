// EZD-668 (phase-58 EZD-668 "Serves ... it names the served object"; vault/build/assumptions/EZD-668.md Settled "What a
// disconnect may serve": "a dangling id reads as serving nothing"): what a selected disconnect's inspector shows. Its
// words are the inspector's own (inspector-fields messages), so this file is imported only by the inspector.
import type { ModelObject } from '@ezdraft/geometry';
import type { MessageKey } from '../../../server/messages/catalog';
import type { Objects } from '../../model/patches';
import { sameId } from '../../shared/ids';
import {
  isDisconnectServable,
  parsedAll,
  storedDisconnect,
  type ServedObject,
} from '../../electrical/disconnect';

type Device = Extract<ModelObject, { type: 'device' }>;

export type DisconnectView = {
  /** The object it serves, or null when it serves nothing (no id, or one that names no servable object). */
  served: { id: string; label: MessageKey } | null;
  /** Null is not given. */
  lockable: boolean | null;
};

/** The words that name a served object (wording for Josh, vault/build/assumptions/EZD-668.md). */
export const servedLabel = (o: ServedObject): MessageKey =>
  `office.inspector.disconnect.served.${o.data.attributes.kind}` as MessageKey;

/** One selected disconnect's Serves and Lockable, or null when the id is not a disconnect. */
export function disconnectView(objects: Objects, id: string): DisconnectView | null {
  const stored = storedDisconnect(objects, id);
  if (stored === null) return null;
  const all = parsedAll(objects);
  const me = all.find((o): o is Device => o.type === 'device' && sameId(o.id, id));
  if (me === undefined) return null;
  // The same reading as the geometry package's disconnectServes (ids compared without case; an id that names no object
  // serves nothing), done here so that function stays out of the editor's first download (CLAUDE.md rule 11): this
  // file loads with the inspector, the schema file with the page.
  const servesId = me.data.attributes.servesObjectId ?? null;
  const target = servesId === null ? undefined : all.find((o) => sameId(o.id, servesId));
  const served = target !== undefined && isDisconnectServable(target) ? target : null;
  return {
    served: served === null ? null : { id: served.id, label: servedLabel(served) },
    lockable: me.data.attributes.lockable ?? null,
  };
}
