// EZD-3061 (2.5D build spec "Input and editing > Placement behavior" "Ceiling item: clicking in plan places it at the
// room's ceiling height"; "Tools by view" Plan "Ceiling light, Floor and ceiling items"; "Model data > Device and
// fixture" host "wall id, ceiling or floor"; audit decision "Devices (reversal 3)": "floor and ceiling devices keep a
// free plan position"; AC-EZD-3061-1, -2, -3): the click of the Plan's Ceiling light and Floor and ceiling items tools.
// A click places one device of the item's chosen kind at the clicked point, hosted on the ceiling or the floor (the
// host its kind takes, geometry deviceHostKinds), with no wall, no offset and no height of its own: its height is read
// (geometry hostedDeviceHeight), so a ceiling item follows the room's ceiling record and a floor item sits at 0. One
// change set, so one undo step. Loaded with the device tools' lazy module (features/electrical.tsx). Pure: no React.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type DeviceKind,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import { deviceHostKinds } from '@ezdraft/geometry/electrical';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change } from '../model/patches';
import { openFloorId } from '../plan/batches';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { chosenKind, isHostedToolbarItem, TOOLBAR_KINDS } from '../electrical/toolbar-items';
import type { ElectricalToolbarState } from '../electrical/toolbar-state';

/** The host a kind placed from the Plan takes: the ceiling when it may, else the floor; null for a wall-only kind. */
export function planHostOf(kind: DeviceKind): 'ceiling' | 'floor' | null {
  const hosts = deviceHostKinds(kind);
  if (hosts.includes('ceiling')) return 'ceiling';
  if (hosts.includes('floor')) return 'floor';
  return null;
}

/** The change one placement makes, or null when the kind takes neither host or the device would not be valid. */
export function hostedItemPlacement(
  kind: string,
  at: Point,
  ctx: { level: string; newId: () => string; status: ObjectStatus },
): Change | null {
  const known = Object.values(TOOLBAR_KINDS).some((ks) => ks.includes(kind));
  if (!known) return null;
  const host = planHostOf(kind as DeviceKind);
  if (host === null) return null;
  const id = ctx.newId();
  const data = {
    geometry: { point: { x: at.x, y: at.y }, host: { kind: host } },
    status: ctx.status,
    level: ctx.level,
    attributes: { kind },
  };
  const parsed = parseStoredObject({
    id,
    type: 'device',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'device',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}

export type HostedItemReceiverDeps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  toolbar: { get(): ElectricalToolbarState };
  chosenFloor: () => string | null;
  newStatus: () => ObjectStatus;
  newId: () => string;
  select: (ids: readonly string[]) => void;
  onMessage: (key: MessageKey) => void;
};

/** The armed hosted item's receiver: each click places one device of its chosen kind and selects it. */
export function hostedItemReceiver(deps: HostedItemReceiverDeps): PlanPointerReceiver {
  return (e: PlanPointerEvent) => {
    if (e.kind !== 'click') return;
    const s = deps.toolbar.get();
    if (!isHostedToolbarItem(s.armed)) return;
    const level = openFloorId(deps.store.getState().objects, deps.chosenFloor());
    if (level === null) return;
    const change = hostedItemPlacement(chosenKind(s.kinds, s.armed), e.model, {
      level,
      newId: deps.newId,
      status: deps.newStatus(),
    });
    if (change === null) {
      deps.onMessage('office.ceiling.device.place_failed');
      return;
    }
    deps.store.applyEdit([change]);
    deps.select([change.id]);
  };
}
