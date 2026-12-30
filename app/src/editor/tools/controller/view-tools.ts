// EZD-1919: the tools that open a screen or a mode over the plan and take no plan input: Cabinets (EZD-404),
// Countertops (EZD-412) and Electrical (EZD-601). They turn on without Edit model and stay on through a pause;
// Esc turns them off.
import type { DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type ViewTool =
  | { id: 'cabinets'; state: null }
  | { id: 'countertops'; state: null }
  | { id: 'electrical'; state: null }
  // EZD-3040b: the Plan's Devices tool, an Edit model tool that, like Electrical, leaves the plan's presses to selection.
  | { id: 'devices'; state: null }
  // EZD-3061: the Plan's Ceiling light and Floor and ceiling items tools, placing as Devices does.
  | { id: 'ceiling-light'; state: null }
  | { id: 'floor-ceiling-items'; state: null };

const off = (c: DrawingCore) => c.selectTool(null);

// EZD-404: the cabinet screen covers the plan, so no plan object stays selected under it. EZD-412: so does the
// countertop screen.
export const screenToolDriver = <T extends ViewTool>(): ToolDriver<T> => ({
  viewOnly: true,
  init: () => null,
  activate: (c) => c.link?.select([]),
  escape: off,
});

// EZD-601: electrical mode leaves the plan's presses to selection (S06 "Canvas click on device: Selects device").
export const electricalDriver: ToolDriver<Extract<ViewTool, { id: 'electrical' }>> = {
  viewOnly: true,
  leavesPresses: true,
  hoverSelect: true,
  init: () => null,
  escape: off,
};

// EZD-3040b (ticket "Placing on the Plan uses the existing click behaviour"): the Plan's Devices tool. The device
// toolbar's armed item takes the plan's clicks through the tool route (features/electrical.tsx); with none armed a
// press selects, as in Electrical mode. Unlike Electrical it needs Edit model, so it is paused, not kept, in view only.
const placingDriver = <T extends ViewTool>(): ToolDriver<T> => ({
  leavesPresses: true,
  hoverSelect: true,
  init: () => null,
  escape: off,
});
export const devicesDriver = placingDriver<Extract<ViewTool, { id: 'devices' }>>();

// EZD-3061 (2.5D build spec "Tools by view" Plan "Ceiling light, Floor and ceiling items"): the Plan's Ceiling light
// and Floor and ceiling items tools drive as Devices does: their one toolbar item is armed when they turn on and takes
// the plan's clicks through the tool route (features/electrical.tsx); disarmed, a press selects.
export const ceilingLightDriver = placingDriver<Extract<ViewTool, { id: 'ceiling-light' }>>();
export const floorCeilingItemsDriver =
  placingDriver<Extract<ViewTool, { id: 'floor-ceiling-items' }>>();
