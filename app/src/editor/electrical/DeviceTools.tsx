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
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { Point } from '@ezdraft/geometry';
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
import { CIRCUIT_TOOL, PANEL_TOOL, SWITCH_LEG_TOOL } from './toolbar-items';
import { createElectricalToolbar } from './toolbar-state';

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
};

export function DeviceTools({ slot, paused, handle, selection, defaults }: DeviceToolsProps): ReactElement {
  const [toolbar] = useState(createElectricalToolbar);
  // EZD-604: 'circuit' is the Circuit tool; any other armed item places devices.
  const readArmed = () => {
    const a = toolbar.get().armed;
    if (a === null) return 'none';
    if (a === PANEL_TOOL) return 'panel';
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
      <DeviceToolbar toolbar={toolbar} paused={paused} />
      {menu !== null && !paused && base !== null ? (
        <DeviceMenu request={menu} store={base.store} onClose={close} onMessage={base.onMessage} />
      ) : null}
    </>
  );
}
