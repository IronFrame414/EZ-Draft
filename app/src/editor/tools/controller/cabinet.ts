// EZD-3057 (2.5D build spec "Input and editing > Placement behavior" Cabinet; "Tools by view" Plan "Cabinet";
// AC-EZD-3057-1 to -4): the Plan's Cabinet tool. The picker (parts/cabinet.tsx) sets the standard configuration; each
// click (a mouse press, or a touch lift) near a wall adds that cabinet hosted on the wall (cabinets/cabinet-tool.ts),
// as one undo step. A placement EZD-3020 refuses shows its message; a click near no wall says so and adds nothing.
// Esc leaves the tool. EZD-3058: a base cabinet clicked in open floor starts or joins an island run (one undo step),
// its new run at the project's island base height.
import type { MessageKey } from '../../../server/messages/catalog';
import { parsedModel } from '../../cabinets/appliance-space';
import { cabinetToolClick, type CabinetChoice } from '../../cabinets/cabinet-tool';
import type { PlanPointerEvent } from '../../plan/input';
import { NO_CONTEXT, freeSnap, newStatus, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type CabinetTool = { id: 'cabinet'; state: { choice: CabinetChoice | null } };

// The message a click near no wall shows (vault/build/assumptions/EZD-3057.md).
export const CABINET_TOOL_NOT_NEAR: MessageKey = 'office.cabinet_tool.not_near';
// The message a click with nothing picked shows.
export const CABINET_TOOL_PICK_FIRST: MessageKey = 'office.cabinet_tool.pick_first';

function onCabinetPointer(c: DrawingCore, t: CabinetTool, event: PlanPointerEvent): void {
  const level = c.level;
  if (level === null) return;
  c.lastSnap = freeSnap(c, event.model);
  c.lastContext = NO_CONTEXT;
  const click = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
  if (click) {
    const choice = t.state.choice;
    if (choice === null) c.deps.onMessage(CABINET_TOOL_PICK_FIRST);
    else {
      // The raw point: the side of the wall clicked and the distance from its face are the click's own.
      const r = cabinetToolClick({
        objects: [...c.walls, ...c.cabinets],
        at: event.model,
        choice,
        level,
        status: newStatus(c),
        newId: c.newId,
        ...islandBaseHeightOf(c),
        // EZD-2241: an appliance space's created items read the whole model and the project's Defaults.
        ...(choice.appliances === undefined
          ? {}
          : { model: parsedModel(c.store.getState().objects), defaults: c.deps.defaults?.() ?? null }),
      });
      if (r.kind === 'placed' || r.kind === 'island') c.store.applyEdit(r.changes);
      else if (r.kind === 'refused') c.deps.onMessage(r.message as MessageKey);
      else c.deps.onMessage(CABINET_TOOL_NOT_NEAR);
    }
  }
  c.emitFrame();
}

const islandBaseHeightOf = (c: DrawingCore): { islandBaseHeight?: number } => {
  const h = c.islandBaseHeight();
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? { islandBaseHeight: h } : {};
};

export const cabinetDriver: ToolDriver<CabinetTool> = {
  init: () => ({ choice: null }),
  // A tool turned on fresh has nothing picked.
  activate: (c) => c.setUi({ cabinetChoice: null }),
  pointer: onCabinetPointer,
  escape: (c) => c.selectTool(null),
};

// The picker's choice, kept while the tool is on.
export function setCabinetChoice(c: DrawingCore, choice: CabinetChoice | null): void {
  const t = c.tool;
  if (t === null || t.id !== 'cabinet') return;
  c.tool = { id: 'cabinet', state: { choice } };
  c.setUi({ cabinetChoice: choice?.id ?? null });
}
