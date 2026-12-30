'use client';
// EZD-602 (S06 Controls Device toolbar rows, "Canvas right-click | Context menu: assign to circuit, set GFCI/AFCI,
// delete. | Edit model."; 11 Budgets; vault/build/assumptions.md EZD-602): electrical mode's device tools, loaded with
// its lazy module. It holds the toolbar's state while electrical mode is open, puts the armed item's receiver in the
// editor's slot (none while paused), and opens the device menu on a right-click or long-press over a device. The
// store and the other things a placing tool is given come from the slot's `base`.
// EZD-604: the Circuit item arms the Circuit tool (circuit-tool.ts) instead of a placing receiver.
// EZD-605: the Switch leg item arms the Switch leg tool (switch-leg-tool.ts).
// EZD-630: the Panel item arms the Panel tool (panel-tool.ts).
// EZD-668: while the inspector's Serves Choose is open for a disconnect (serves-pick.ts), the next plan click goes to
// the Serves pick (serves-pick-tool.ts) ahead of any armed item; it is offered only while these tools are here and not paused.
// EZD-3040b (ticket "Picking a device tool turns its layer on if it was off"; AC-EZD-3040b-2): arming a device item, or
// choosing another kind while it is armed, turns that kind's model layer (Electrical or Lighting, geometry
// modelLayerOf) on; only the change does it, so the eye can be turned off again while the item stays armed. With
// `placingOnly` (the Plan's Devices tool) the toolbar shows the device placing items only.
// EZD-3061 (2.5D build spec "Tools by view" Plan "Ceiling light, Floor and ceiling items"; AC-EZD-3061-1 to -3): with
// `hostedItem` (the Plan's Ceiling light or Floor and ceiling items tool) the toolbar shows that one item, armed when
// the tool turns on (so its layer comes on), and its clicks place ceiling- or floor-hosted devices
// (tools/hosted-item-tool.ts).
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { modelLayerOf, type ModelLayer } from '@ezdraft/geometry/drawing';
import { circuitToolReceiver } from './circuit-tool';
import { circuitView } from './circuit-view';
import { servesPickReceiver } from './serves-pick-tool';
import { deviceMenuAt, toolbarDeviceReceiver, type ToolbarReceiverDeps } from './device-toolbar';
import { DeviceMenu, type DeviceMenuRequest } from './DeviceMenu';
import { DeviceToolbar } from './DeviceToolbar';
import { panelToolReceiver } from './panel-tool';
import { servesPick } from './serves-pick';
import { switchLegToolReceiver } from './switch-leg-tool';
import type { ReceiverSlot } from './receiver-slot';
import { hostedItemReceiver } from '../tools/hosted-item-tool';
import {
  chosenKind,
  CIRCUIT_TOOL,
  PANEL_TOOL,
  SWITCH_LEG_TOOL,
  TOOLBAR_KINDS,
  isHostedToolbarItem,
  type DeviceToolbarItem,
  type HostedToolbarItem,
} from './toolbar-items';
import { createElectricalToolbar, type ElectricalToolbar } from './toolbar-state';

export type ToolBase = Omit<ToolbarReceiverDeps, 'toolbar'>;

export type DeviceToolsProps = {
  slot: ReceiverSlot<ToolBase>;
  paused: boolean;
  handle: {
    onContextMenu(listener: (screen: Point, client: Point) => boolean): () => void;
    screenToModel(p: Point): Point;
  };
  selection: Parameters<typeof deviceMenuAt>[1];
  // EZD-3022: the open project's Defaults, whose mounting heights a placed device stores.
  defaults?: { get(): Readonly<Record<string, unknown>> } | null;
  // EZD-3040b: the session's model layers, whose Electrical or Lighting eye arming a device item turns on.
  layers?: LayerEyes | null;
  // EZD-3040b: the Plan's Devices tool: only the device placing items (no Panel, Switch leg or Circuit).
  placingOnly?: boolean;
  // EZD-3061: the Plan's Ceiling light or Floor and ceiling items tool: only this item, armed from the start.
  hostedItem?: HostedToolbarItem;
};

/** EZD-3040b: the session's layer setting, whose model layers (read at each arming) hold the eyes. */
export type LayerEyes = {
  modelLayers(): { set(id: ModelLayer, patch: { visible: boolean }): void };
};

/** EZD-3040b: the model layer a device of the kind is drawn on (Electrical or Lighting), as the Plan reads it. */
export function deviceKindLayer(kind: string): ModelLayer | null {
  return modelLayerOf(
    {
      id: 'device',
      type: 'device',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: { attributes: { kind } },
    },
    [],
  );
}

/**
 * EZD-3040b: turns on the layer of the armed device item's kind each time the armed item or its kind changes. Returns
 * the unsubscribe.
 */
export function layerOnWithArmedDevice(
  toolbar: Pick<ElectricalToolbar, 'get' | 'subscribe'>,
  layers: LayerEyes,
): () => void {
  const armedKind = (): string | null => {
    const s = toolbar.get();
    const item = s.armed;
    if (item === null || !Object.hasOwn(TOOLBAR_KINDS, item)) return null;
    return chosenKind(s.kinds, item as DeviceToolbarItem);
  };
  let last = armedKind();
  return toolbar.subscribe(() => {
    const next = armedKind();
    if (next === last) return;
    last = next;
    const layer = next === null ? null : deviceKindLayer(next);
    if (layer !== null) layers.modelLayers().set(layer, { visible: true });
  });
}

export function DeviceTools({
  slot,
  paused,
  handle,
  selection,
  defaults,
  layers,
  placingOnly = false,
  hostedItem,
}: DeviceToolsProps): ReactElement {
  const [toolbar] = useState(createElectricalToolbar);
  // EZD-3040b: arming a device item turns its layer on.
  useEffect(
    () => (layers ? layerOnWithArmedDevice(toolbar, layers) : undefined),
    [toolbar, layers],
  );
  // EZD-3061: the hosted item is armed as the tool turns on, after the layer rule above listens, so its layer comes on.
  useEffect(() => {
    if (hostedItem !== undefined) toolbar.set({ armed: hostedItem });
  }, [toolbar, hostedItem]);
  // EZD-604: 'circuit' is the Circuit tool; any other armed item places devices.
  const readArmed = () => {
    const a = toolbar.get().armed;
    if (a === null) return 'none';
    if (a === PANEL_TOOL) return 'panel';
    if (isHostedToolbarItem(a)) return 'hosted';
    return a === CIRCUIT_TOOL ? 'circuit' : a === SWITCH_LEG_TOOL ? 'switch-leg' : 'device';
  };
  const armed = useSyncExternalStore(toolbar.subscribe, readArmed, () => 'none' as const);
  const readBase = () => slot.getState().base;
  const base = useSyncExternalStore(slot.subscribe, readBase, readBase);
  const [menu, setMenu] = useState<DeviceMenuRequest | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const picking = useSyncExternalStore(
    servesPick.subscribe,
    () => servesPick.get().disconnect,
    () => null,
  );

  // EZD-668: the Serves pick is offered while these tools can take its click.
  useEffect(() => {
    const live = !paused && base !== null;
    servesPick.set(live ? { available: true } : { available: false, disconnect: null });
    return () => servesPick.set({ available: false, disconnect: null });
  }, [paused, base]);

  useEffect(() => {
    if (paused || base === null || picking === null) return;
    slot.setState({
      tool: servesPickReceiver({
        store: base.store,
        chosenFloor: base.chosenFloor,
        disconnect: () => servesPick.get().disconnect,
        done: () => servesPick.set({ disconnect: null }),
        onMessage: base.onMessage,
      }),
    });
    return () => slot.setState({ tool: null });
  }, [paused, picking, base, slot]);

  useEffect(() => {
    if (paused || armed === 'none' || base === null || picking !== null) return;
    slot.setState({
      tool:
        armed === 'circuit'
          ? circuitToolReceiver({
              store: base.store,
              pickAt: (p) => selection.pickAt(p),
              circuit: () => circuitView.get().circuit,
              select: base.select,
              onMessage: base.onMessage,
            })
          : armed === 'switch-leg'
            ? switchLegToolReceiver({
                store: base.store,
                pickAt: (p) => selection.pickAt(p),
                newStatus: base.newStatus,
                newId: base.newId,
                select: base.select,
                onMessage: base.onMessage,
              })
            : armed === 'hosted'
              ? hostedItemReceiver({ ...base, toolbar })
              : armed === 'panel'
              ? panelToolReceiver({
                  store: base.store,
                  chosenFloor: base.chosenFloor,
                  select: base.select,
                  onMessage: base.onMessage,
                })
              : toolbarDeviceReceiver({ ...base, toolbar, mounting: () => defaults?.get() ?? null }),
    });
    return () => slot.setState({ tool: null });
  }, [paused, armed, base, slot, toolbar, selection, picking, defaults]);

  useEffect(() => {
    if (paused || base === null) return;
    return handle.onContextMenu((screen, client) => {
      const req = deviceMenuAt(
        base.store.getState().objects,
        selection,
        handle.screenToModel(screen),
        client,
      );
      if (req === null) return false;
      setMenu(req);
      return true;
    });
  }, [paused, handle, base, selection]);

  return (
    <>
      <DeviceToolbar
        toolbar={toolbar}
        paused={paused}
        placingOnly={placingOnly}
        {...(hostedItem === undefined ? {} : { only: hostedItem })}
      />
      {menu !== null && !paused && base !== null ? (
        <DeviceMenu request={menu} store={base.store} onClose={close} onMessage={base.onMessage} />
      ) : null}
    </>
  );
}
