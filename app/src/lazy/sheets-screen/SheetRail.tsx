'use client';
// EZD-704 (S13 Layout "rail is replaced by Sheet tools ... Sheet rail adds Check"; S13 Rail controls Select (V) default,
// Pan (H), Revision cloud, Keynote, Text (T), Callout, Check (not in mockup) "Runs the code check; results list opens in
// the inspector", Run code check permission; S13 "Keyboard V, H, T | Tool shortcuts | Editable under Defaults"; board
// S13Sheets rail; vault/build/assumptions/EZD-704.md Settled): the Sheets screen's rail. The tools' keys are the
// company key map's (04 Tool rail: Text, Detail callout and Revision cloud on Plan and Sheets; Pan on Sheets). The
// placing tools need Edit model and the lock (S13 Permissions "Edit sheets"); without them they are shown paused (S13
// States "View-only: annotation tools disabled"). Check shows only to a member who may run the code check, and opens
// the code check results with a run. The Viewport tool stays in the left panel (assumptions EZD-704); Title block and
// Symbol key are added by EZD-710 and EZD-706.
import { useEffect, useState, type ReactElement } from 'react';
import { ToolRail } from '../../components/shell/ToolRail';
import type { RailEntry, RailTool } from '../../components/shell/rail-types';
import { commandForKey, keyLabel, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import { readCodeCheck, type CodeCheckOutcome } from '../../editor/check/check-client';
import { PLACING_TOOLS, type SheetTool } from './sheet-annotations';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';

// The company key map's command for each tool that has one.
const COMMAND: Partial<Record<SheetTool, string>> = {
  select: 'select',
  pan: 'pan',
  text: 'text',
  cloud: 'revision-cloud',
  callout: 'detail-callout',
  // EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"): Keynote's key (Shift+K).
  keynote: 'keynote',
};
const TOOL_OF: Record<string, SheetTool> = Object.fromEntries(
  Object.entries(COMMAND).map(([tool, cmd]) => [cmd, tool as SheetTool]),
);

const TOOLS: readonly { id: SheetTool; icon: RailTool['icon']; label: RailTool['label'] }[] = [
  { id: 'select', icon: 'arrow_selector_tool', label: 'office.sheets.tool.select' },
  { id: 'pan', icon: 'front_hand', label: 'office.sheets.tool.pan' },
  { id: 'cloud', icon: 'cloud', label: 'office.sheets.tool.cloud' },
  { id: 'keynote', icon: 'sort', label: 'office.sheets.tool.keynote' },
  { id: 'text', icon: 'title', label: 'office.sheets.tool.text' },
  { id: 'callout', icon: 'radio_button_checked', label: 'office.sheets.tool.callout' },
];
export const CHECK_TOOL_ID = 'check';

export function sheetRailTools(bindings: ShortcutBindings): RailEntry[] {
  const tool = (t: (typeof TOOLS)[number]): RailTool => {
    const cmd = COMMAND[t.id];
    const key = cmd === undefined ? undefined : bindings[cmd];
    return { kind: 'tool', id: t.id, icon: t.icon, label: t.label, ...(key ? { shortcut: keyLabel(key) } : {}) };
  };
  return [tool(TOOLS[0]!), tool(TOOLS[1]!), { kind: 'separator' }, ...TOOLS.slice(2).map(tool)];
}

export function SheetRail({
  screen,
  canEdit,
  bindings,
  readCheck = readCodeCheck,
}: {
  screen: SheetsScreen;
  canEdit: boolean;
  bindings: ShortcutBindings;
  readCheck?: (projectId: string) => Promise<CodeCheckOutcome>;
}): ReactElement {
  const state = useSheetsScreen(screen);
  const [canCheck, setCanCheck] = useState(false);
  useEffect(() => {
    let on = true;
    void readCheck(screen.projectId).then(
      (out) => {
        if (on) setCanCheck(out.ok && out.answer.canRun);
      },
      () => {},
    );
    return () => {
      on = false;
    };
  }, [screen.projectId, readCheck]);

  // A placing tool is let go when editing stops (the lock was lost, a version shows).
  useEffect(() => {
    if (!canEdit && PLACING_TOOLS.includes(screen.get().tool)) screen.setTool('select');
  }, [canEdit, screen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const cmd = commandForKey(bindings, e);
      const tool = cmd === null ? undefined : TOOL_OF[cmd];
      if (tool === undefined) return;
      if (!canEdit && PLACING_TOOLS.includes(tool)) return;
      e.preventDefault();
      screen.setTool(tool);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, canEdit, screen]);

  const bottom: RailTool[] = canCheck
    ? [
        {
          kind: 'tool',
          id: CHECK_TOOL_ID,
          icon: 'rule',
          label: 'office.sheets.tool.check',
          ...(bindings.check ? { shortcut: keyLabel(bindings.check) } : {}),
        },
      ]
    : [];
  return (
    <ToolRail
      top={sheetRailTools(bindings)}
      bottom={bottom}
      activeId={state.tool}
      paused={canEdit ? undefined : PLACING_TOOLS}
      onSelect={(id) => {
        if (id === CHECK_TOOL_ID) screen.openReview(true);
        else if (TOOLS.some((t) => t.id === id) && (canEdit || !PLACING_TOOLS.includes(id as SheetTool)))
          screen.setTool(id as SheetTool);
      }}
    />
  );
}
