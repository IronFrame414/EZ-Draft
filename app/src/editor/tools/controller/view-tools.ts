// EZD-1919: the tools that open a screen or a mode over the plan and take no plan input: Cabinets (EZD-404),
// Countertops (EZD-412) and Electrical (EZD-601). They turn on without Edit model and stay on through a pause;
// Esc turns them off.
import type { DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type ViewTool =
  | { id: 'cabinets'; state: null }
  | { id: 'countertops'; state: null }
  | { id: 'electrical'; state: null };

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
