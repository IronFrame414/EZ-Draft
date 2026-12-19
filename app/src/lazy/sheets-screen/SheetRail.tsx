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
// EZD-2146 (Q-0932; S13 Rail: Viewport, Title block, Symbol key; board S13Sheets rail "Select, Pan | Viewport,
// Revision cloud, Keynote, Text, Callout | Title block, Symbol key", icons crop_free, view_sidebar, key;
// AC-EZD-2146-1, -2): the three buttons as drawn, reusing what is there. Viewport starts the left panel's viewport
// tool (it comes into view with the focus on Add viewport); Title block opens Settings > Title block, where the title
// block fields are edited, for a member who holds Title block, and is shown disabled with the reason otherwise;
// Symbol key opens a menu of On every sheet / On cover only, the set's key placement the key on each sheet follows.
// Title block opens Settings in a new tab, so the editor (and its lock) stays open behind it. The three carry the
// company keys Shift+V, Shift+I and Shift+Y. Viewport and Symbol key change the sheets, so they need Edit model and the lock, as the placing tools
// (vault/build/assumptions/EZD-2146.md).
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { KeyPlacement } from '@ezdraft/geometry';
import { ToolRail } from '../../components/shell/ToolRail';
import type { RailEntry, RailTool } from '../../components/shell/rail-types';
import type { MessageKey } from '../../server/messages/catalog';
import { commandForKey, keyLabel, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import { useT } from '../../lib/messages';
import { useMenuDismiss } from '../../a11y/use-menu-dismiss';
import { readCodeCheck, type CodeCheckOutcome } from '../../editor/check/check-client';
import { PLACING_TOOLS, type SheetTool } from './sheet-annotations';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';
import styles from './SheetsScreen.module.css';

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
  { id: 'pan', icon: 'pan_tool', label: 'office.sheets.tool.pan' },
  { id: 'cloud', icon: 'cloud', label: 'office.sheets.tool.cloud' },
  { id: 'keynote', icon: 'format_list_numbered', label: 'office.sheets.tool.keynote' },
  { id: 'text', icon: 'title', label: 'office.sheets.tool.text' },
  { id: 'callout', icon: 'near_me', label: 'office.sheets.tool.callout' },
];
export const CHECK_TOOL_ID = 'check';
// EZD-2146: the rail's three action buttons (not tools that stay on).
export const VIEWPORT_ID = 'viewport';
export const TITLE_BLOCK_ID = 'title-block';
export const SYMBOL_KEY_ID = 'symbol-key';
// Where the title block fields are edited (S15b Settings > Title block).
export const TITLE_BLOCK_HREF = '/settings/title-block';
const KEY_PLACEMENTS: readonly { value: KeyPlacement; label: MessageKey }[] = [
  { value: 'every_sheet', label: 'office.sheets.key.every_sheet' },
  { value: 'cover_only', label: 'office.sheets.key.cover_only' },
];

// Symbol key's rail button.
const keyButton = (): HTMLElement | null =>
  typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(`[data-rail-tool="${SYMBOL_KEY_ID}"]`);

export function sheetRailTools(
  bindings: ShortcutBindings,
  { canEditTitleBlock = true }: { canEditTitleBlock?: boolean } = {},
): RailEntry[] {
  const shortcut = (cmd: string | undefined) => {
    const key = cmd === undefined ? undefined : bindings[cmd];
    return key ? { shortcut: keyLabel(key) } : {};
  };
  const tool = (t: (typeof TOOLS)[number]): RailTool => ({
    kind: 'tool',
    id: t.id,
    icon: t.icon,
    label: t.label,
    ...shortcut(COMMAND[t.id]),
  });
  // The action buttons' commands are their ids.
  const action = (id: string, icon: RailTool['icon'], label: RailTool['label']): RailTool => ({
    kind: 'tool',
    id,
    icon,
    label,
    ...shortcut(id),
  });
  return [
    tool(TOOLS[0]!),
    tool(TOOLS[1]!),
    { kind: 'separator' },
    action(VIEWPORT_ID, 'crop_free', 'office.sheets.tool.viewport'),
    ...TOOLS.slice(2).map(tool),
    { kind: 'separator' },
    action(
      TITLE_BLOCK_ID,
      'view_sidebar',
      canEditTitleBlock ? 'office.sheets.tool.title_block' : 'office.sheets.tool.title_block_denied',
    ),
    { ...action(SYMBOL_KEY_ID, 'key', 'office.sheets.tool.symbol_key'), menu: true },
  ];
}

// The rail buttons shown disabled: the placing tools, Viewport and Symbol key without Edit model and the lock; Title
// block without the Title block permission.
export function sheetRailPaused(canEdit: boolean, canEditTitleBlock: boolean): readonly string[] | undefined {
  const paused = [
    ...(canEdit ? [] : [...PLACING_TOOLS, VIEWPORT_ID, SYMBOL_KEY_ID]),
    ...(canEditTitleBlock ? [] : [TITLE_BLOCK_ID]),
  ];
  return paused.length === 0 ? undefined : paused;
}

// Symbol key's menu, beside its rail button: the set's placement, checked; a choice writes it and closes the menu, as
// Escape and a press outside do.
// EZD-2171 (audit 2026-12-17 N6; AC-EZD-2171-2): built on the shared menu helper (a11y/use-menu-dismiss.ts): up and
// down arrows, Home and End move between the choices, Escape closes it and puts focus back on its button, Tab closes
// it. On open the checked choice takes focus (as before; the helper's first-item focus is replaced just after).
function KeyPlacementMenu({
  screen,
  anchor,
  onClose,
}: {
  screen: SheetsScreen;
  anchor: DOMRect;
  onClose: (refocus: boolean) => void;
}): ReactElement {
  const t = useT();
  useSheetsScreen(screen);
  const placement = screen.keyPlacement();
  const ref = useRef<HTMLDivElement>(null);
  const [triggerRef] = useState(() => ({ current: keyButton() }));
  const close = useCallback(() => onClose(false), [onClose]);
  useMenuDismiss({ open: true, onClose: close, triggerRef, menuRef: ref });
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, []);
  return (
    <div
      ref={ref}
      className={styles.railMenu}
      style={{ left: anchor.right + 8, top: anchor.top }}
      role="menu"
      aria-label={t('office.sheets.tool.symbol_key')}
      data-testid="sheet-key-placement"
    >
      {KEY_PLACEMENTS.map((p) => (
        <button
          key={p.value}
          type="button"
          role="menuitemradio"
          aria-checked={p.value === placement}
          className={styles.menuItem}
          data-testid={`sheet-key-placement-${p.value}`}
          onClick={() => {
            screen.setKeyPlacement(p.value);
            onClose(true);
          }}
        >
          {t(p.label)}
        </button>
      ))}
    </div>
  );
}

export function SheetRail({
  screen,
  canEdit,
  bindings,
  readCheck = readCodeCheck,
  openTitleBlock = () => window.open(TITLE_BLOCK_HREF, '_blank', 'noopener'),
}: {
  screen: SheetsScreen;
  canEdit: boolean;
  bindings: ShortcutBindings;
  readCheck?: (projectId: string) => Promise<CodeCheckOutcome>;
  // EZD-2146: opens the title block fields (Settings > Title block); a test passes its own.
  openTitleBlock?: () => void;
}): ReactElement {
  const state = useSheetsScreen(screen);
  const canEditTitleBlock = state.canEditTitleBlock;
  // EZD-2146: Symbol key's menu, placed by its rail button; null while closed.
  const [keyMenuAt, setKeyMenu] = useState<DOMRect | null>(null);
  // The menu shows only while the member may edit (it closes when the lock is lost or a version shows).
  const keyMenu = canEdit ? keyMenuAt : null;
  const closeKeyMenu = useCallback((refocus: boolean) => {
    setKeyMenu(null);
    if (refocus) document.querySelector<HTMLElement>(`[data-rail-tool="${SYMBOL_KEY_ID}"]`)?.focus();
  }, []);
  // EZD-2146: what pressing (or the key of) Viewport, Title block or Symbol key does; false for any other id.
  const act = (id: string): boolean => {
    if (id === VIEWPORT_ID) {
      if (canEdit) screen.startViewportTool();
    } else if (id === TITLE_BLOCK_ID) {
      if (canEditTitleBlock) openTitleBlock();
    } else if (id === SYMBOL_KEY_ID) {
      if (keyMenu !== null) setKeyMenu(null);
      else if (canEdit) setKeyMenu(keyButton()?.getBoundingClientRect() ?? null);
    } else return false;
    return true;
  };
  const actRef = useRef(act);
  useEffect(() => {
    actRef.current = act;
  });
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
      if (cmd === VIEWPORT_ID || cmd === TITLE_BLOCK_ID || cmd === SYMBOL_KEY_ID) {
        e.preventDefault();
        actRef.current(cmd);
        return;
      }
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
    <>
      <ToolRail
        top={sheetRailTools(bindings, { canEditTitleBlock })}
        bottom={bottom}
        activeId={state.tool}
        pressedIds={keyMenu !== null ? [SYMBOL_KEY_ID] : undefined}
        paused={sheetRailPaused(canEdit, canEditTitleBlock)}
        onSelect={(id) => {
          if (id === CHECK_TOOL_ID) screen.openReview(true);
          else if (act(id)) return;
          else if (TOOLS.some((t) => t.id === id) && (canEdit || !PLACING_TOOLS.includes(id as SheetTool)))
            screen.setTool(id as SheetTool);
        }}
      />
      {keyMenu !== null && typeof document !== 'undefined'
        ? createPortal(<KeyPlacementMenu screen={screen} anchor={keyMenu} onClose={closeKeyMenu} />, document.body)
        : null}
    </>
  );
}
