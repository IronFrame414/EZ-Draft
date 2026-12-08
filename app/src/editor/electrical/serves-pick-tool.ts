// EZD-668 (phase-58 EZD-668 "Serves (set by clicking an air handler or condenser (EZD-731) or a fixture after choosing
// Serves)"): the Serves pick's plan receiver, put in electrical mode's slot by DeviceTools while serves-pick.ts names a
// disconnect. Pure: no React, no DOM.
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import { openFloorId } from '../plan/batches';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { disconnectChange, servedTargetAt } from './disconnect';

export type ServesPickDeps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  chosenFloor: () => string | null;
  /** The disconnect choosing what it serves. */
  disconnect: () => string | null;
  /** Ends the pick. */
  done: () => void;
  onMessage: (key: MessageKey) => void;
};

/**
 * The Serves pick's receiver: a click on an air handler, condenser or fixture sets the disconnect to serve it (one
 * change) and ends the pick; a click on anything else says what to click and keeps the pick.
 */
export function servesPickReceiver(deps: ServesPickDeps): PlanPointerReceiver {
  return (e: PlanPointerEvent) => {
    if (e.kind !== 'click') return;
    const id = deps.disconnect();
    if (id === null) return;
    const objects = deps.store.getState().objects;
    const level = openFloorId(objects, deps.chosenFloor());
    if (level === null) return;
    const target = servedTargetAt(objects, e.model, level);
    if (target === null) {
      deps.onMessage('office.electrical.disconnect.pick_hint');
      return;
    }
    const change = disconnectChange(objects, id, { servesObjectId: target.id });
    if (change === null) {
      deps.done();
      return;
    }
    deps.store.applyEdit([change]);
    deps.done();
  };
}
