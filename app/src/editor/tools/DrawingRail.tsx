'use client';
// The drawing rail (EZD-1918, split from DrawingTools.tsx; editor plan 5.1; S03 Controls rail). The code is moved
// unchanged: the tool order, the user's order, the Ceiling tool and its key, and the disabled, paused and
// select-only states are as before.
// EZD-210b (vault/plans/EZD-210b.md Decided "DrawingRail"): the rail reads the controller's ui.
// EZD-208b Build step 6 (vault/plans/EZD-208b.md section 3 C4; DB1, DB2): the rail takes `editorRail`'s tools with
// Select first and on by default.
// EZD-5603a Build step 11 (vault/plans/EZD-5603a.md Decided "Rail button"): the Assistant toggle in the bottom group.
// EZD-225 (S06:48; Q-0697 decisions 05): the rail's paused tools for a viewer with Edit model but not the lock.
// EZD-502 (S05 Entry points; S05 Layout; AC-EZD-502-1): the Ceiling tool ends the standard rail's top group for every
// viewer and switches to Ceiling; on Ceiling or Both the rail is the ceiling rail, whose tool is the surface's own.
// EZD-801 (S10 Entry points "Left rail Detail tool (icon frame_inspect)"; vault/build/assumptions/EZD-801.md Settled
// "How the editor is reached"): with `detail`, the Detail tool ends the top group (after Ceiling) and its press, or the
// company's Detail callout key (X), opens the detail editor.
// EZD-811: on the Plan tab they arm the Detail callout tool instead (its hint line opens the detail editor).
import { useMemo, useSyncExternalStore } from 'react';
// EZD-904 (S11 Entry points "Left rail Reference tool (Shift+R) (icon layers)"; vault/build/assumptions/EZD-904.md Settled
// "Reference mode shell"): with `reference` (a project with a drawn reference), the Reference button ends the top group
// (after Detail); its press, or the company's Reference key (Shift+R), turns reference mode on or off, and it shows
// pressed while the mode is on.
// EZD-1616 (S09 Entry points "Left rail Catalog tool (P) ... (icon inventory_2) sits on the standard rail ... between
// Ceiling and Dimension"; S09 Controls "Opens/closes the catalog drawer ... Pressed state while drawer open";
// vault/build/assumptions/EZD-1616.md): with `catalog`, the Catalog button follows Ceiling in the top group for every
// viewer (S09 Permissions "View catalog drawer: View projects"); its press opens or closes the drawer, and it shows
// pressed while the drawer is open. Its key (P) is the catalog feature's (features/catalog.tsx).
// EZD-1008 (S07 Layout "Tool rail: standard rail plus the code Check button. Drawing tools switch to the Plan tab with
// that tool active"; 04 Tool rail "Shown on"; vault/build/assumptions/EZD-1008.md Settled "Rail on 3D"): with `screen`
// (the 3D tab), the rail shows only the tools that screen lists, in the same order and states; the screen takes each
// press first (3D: Select and Measure stay on 3D, a drawing tool opens Plan and the press then turns it on here), and
// says which tool shows on. The ceiling rail, the Detail and Reference buttons and their keys are off there.
import { orderRailTools, type RailTool } from '../../components/shell/rail-types';
import type { ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { railToolsWithKeys } from '../help/rail-keys';
import { useCommandKey } from '../shared/use-command-key';
import { ToolRail } from '../../components/shell/ToolRail';
import { ASSISTANT_RAIL_TOOL } from '../assistant/assistant-ui';
import {
  CEILING_RAIL_TOOL,
  ceilingRail,
  type CeilingToolId,
  type SurfaceSetting,
} from '../ceiling/surface';
import type { SelectionController } from '../selection/selection-controller';
import type { DrawingController, DrawingUi } from './drawing-controller';
import type { DrawingToolId } from './tool-defs';
import { DETAIL_RAIL_TOOL } from '../details/detail-rail';
import { elevationSection } from '../details/elevation-section';
import { useDetailTool } from '../details/use-detail-tool';
import { useStoreValue } from '../shared/use-store-value';

export type DrawingRailProps = {
  drawing: DrawingController | null;
  selection: SelectionController | null;
  rail: {
    tools: readonly RailTool[];
    disabled: boolean;
    only?: string;
    paused?: readonly string[];
  };
  // EZD-2078: `loading` while the panel's module downloads after the first press; the button is then marked busy.
  assistant?: { open: boolean; loading?: boolean; onToggle: () => void } | null;
  // EZD-502: the plan's surface; without it there is no Ceiling tool.
  surface?: SurfaceSetting | null;
  // EZD-222: the Help button and its key; without it there is no Help button.
  help?: { shortcut: string | undefined; onOpen: () => void } | null;
  // EZD-612: the code Check button (Run code check) and its key; without it there is no Check button.
  check?: { shortcut: string | undefined; onRun: () => void } | null;
  // EZD-801: the project the Detail tool opens the detail editor of; without it there is no Detail tool.
  detail?: { projectId: string } | null;
  // EZD-904: reference mode, while the project has a drawn reference; without it there is no Reference button.
  reference?: { on: boolean; onToggle: () => void } | null;
  // EZD-1616: the catalog drawer, open or not; without it there is no Catalog button.
  catalog?: { open: boolean; onToggle: () => void } | null;
  // EZD-230: the company key map (the Ceiling tool's key and tooltip), and the user's tool order with its change.
  bindings?: ShortcutBindings;
  order?: readonly string[];
  onReorder?: (ids: string[]) => void;
  // EZD-1008: a covering screen that shows this rail (3D); without it the rail is Plan's.
  screen?: RailScreen | null;
};

/** EZD-1008: a covering screen's use of the standard rail. */
export type RailScreen = {
  /** The tool ids the screen shows (top and bottom groups); the rest are left out. */
  readonly tools: readonly string[];
  /** The tool shown on. */
  readonly activeId: string;
  /** Takes a press first: true when the screen used it, false to let the rail do what it does on Plan. */
  readonly onSelect: (id: string) => boolean;
  /**
   * EZD-3071: the screen's own tools, after the rail's top tools: each shown while the rail shows the tool `like`, and
   * paused while that tool is (the 3D place on a face tool follows Wall, an Edit model tool).
   */
  readonly extra?: readonly { readonly tool: RailTool; readonly like: string }[];
};

// EZD-222 (04 Tool rail "Help | ? | Shortcuts and help | Every editor tab"; S03 Help "Rail, bottom"; board S03Plan):
// the last button at the bottom of the rail; its key is the company's.
export function helpRailTool(shortcut: string | undefined): RailTool {
  return { kind: 'tool', id: 'help', icon: 'help', label: 'office.tool.help', shortcut };
}

// EZD-612 (04 Tool rail "Check | Shift+C | Every editor tab", "on the rail of every editor tab, above Help"; board
// S03Plan "Check code (run)", icon `rule`): runs the code check and opens the list.
export function checkRailTool(shortcut: string | undefined): RailTool {
  return { kind: 'tool', id: 'check', icon: 'rule', label: 'office.tool.check', shortcut };
}

/** EZD-904 (S11 Entry points; 04 Tool rail "Reference | Shift+R"): the Reference button. */
export const REFERENCE_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'reference',
  icon: 'layers',
  label: 'office.tool.reference',
  shortcut: 'Shift+R',
};

/** EZD-1616 (S09 Entry points; 04 Tool rail "Catalog | P"): the Catalog button. */
export const CATALOG_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'catalog',
  icon: 'inventory_2',
  label: 'office.tool.catalog',
  shortcut: 'P',
};

export function DrawingRail({
  drawing,
  selection,
  rail,
  assistant,
  surface,
  help,
  check,
  detail: planDetail,
  reference: planReference,
  catalog,
  bindings,
  order,
  onReorder,
  screen,
}: DrawingRailProps) {
  // EZD-1008: on a screen the Detail and Reference buttons, and their keys, are off (04 Tool rail: Plan only).
  const detail = screen ? null : planDetail;
  const reference = screen ? null : planReference;
  const onScreen = (t: RailTool) => !screen || screen.tools.includes(t.id ?? '');
  const ui = useStoreValue<DrawingController, DrawingUi | null>(drawing, (d) => d.getUi(), null);
  const shown = useStoreValue(surface, (s) => s.get(), null);
  // EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"): Assistant's tooltip shows its company key.
  const assistantTool = bindings ? railToolsWithKeys([ASSISTANT_RAIL_TOOL], bindings)[0]! : ASSISTANT_RAIL_TOOL;
  const bottom = [
    ...(assistant ? [assistantTool] : []),
    ...(check ? [checkRailTool(check.shortcut)] : []),
    ...(help ? [helpRailTool(help.shortcut)] : []),
  ].filter(onScreen);
  // EZD-2035: on the cabinet run screen the Detail button shows pressed while it arms the elevation's section line.
  const sectionArmed = useSyncExternalStore(elevationSection.subscribe, elevationSection.get, () => false);
  const onCabinets = ui?.tool === 'cabinets';
  const pressed = [
    ...(assistant?.open ? ['assistant'] : []),
    ...(reference?.on ? [REFERENCE_RAIL_TOOL.id] : []),
    ...(catalog?.open ? [CATALOG_RAIL_TOOL.id] : []),
    ...(onCabinets && sectionArmed && detail ? [DETAIL_RAIL_TOOL.id] : []),
  ];
  const pressedIds = assistant || reference || catalog || pressed.length > 0 ? pressed : undefined;
  const busyIds = assistant?.loading ? ['assistant'] : undefined;
  const select = rail.tools.find((t) => t.id === 'select');
  // EZD-230 (04 Tool rail "Ceiling | G"; Q-0038): the standard rail with every tool's company key, in the user's order.
  // EZD-650 (vault/build/assumptions/EZD-650.md): Garage door is the last tool, so the rail of board S03Plan keeps its
  // order and the button sits under More tools when the rail is full.
  // EZD-3062: Cased opening goes to the end with it, just before it.
  // EZD-3057: the Cabinet tool joins them, first of the three (vault/build/assumptions/EZD-3057.md).
  // EZD-3040b: and the Devices tool, last of all (vault/build/assumptions/EZD-3040b.md).
  const atEnd = (id: string) =>
    id === 'cabinet' ||
    id === 'cased-opening' ||
    id === 'garage-door' ||
    id === 'devices' ||
    // EZD-3061: and the Ceiling light and Floor and ceiling items tools after it.
    id === 'ceiling-light' ||
    id === 'floor-ceiling-items';
  const garage = rail.tools.filter((t) => atEnd(t.id));
  const floorTools = [
    ...rail.tools.filter((t) => !atEnd(t.id)),
    ...(surface ? [CEILING_RAIL_TOOL] : []),
    ...(catalog ? [CATALOG_RAIL_TOOL] : []),
    ...(detail ? [DETAIL_RAIL_TOOL] : []),
    ...(reference ? [REFERENCE_RAIL_TOOL] : []),
    ...garage,
  ];
  // EZD-3071: a screen's own tools, where the tool each follows shows.
  const extra = (screen?.extra ?? []).filter((x) => rail.tools.some((t) => t.id === x.like));
  const floorTop = [
    ...orderRailTools(bindings ? railToolsWithKeys(floorTools, bindings) : floorTools, order ?? []).filter(
      onScreen,
    ),
    ...extra.map((x) => x.tool),
  ];
  const extraPaused = extra.filter((x) => (rail.paused ?? []).includes(x.like)).map((x) => x.tool.id);
  const paused = extraPaused.length === 0 ? rail.paused : [...(rail.paused ?? []), ...extraPaused];
  // EZD-230: the Ceiling key does what its button does, while the button is on (not during Adjust or loading).
  const ceilingOn =
    !screen &&
    surface !== undefined &&
    surface !== null &&
    !rail.disabled &&
    (rail.only ?? 'ceiling') === 'ceiling';
  // EZD-1616: through useCommandKey (one listener shape for the rail's keys).
  const toCeiling = useMemo(
    () =>
      ceilingOn && surface
        ? () => {
            if (surface.get().surface !== 'floor') return false;
            selection?.selectTool();
            surface.setSurface('ceiling');
          }
        : null,
    [ceilingOn, surface, selection],
  );
  useCommandKey(bindings, 'ceiling', toCeiling);
  // EZD-801: the Detail key does what its button does, while the rail is on.
  const detailOn =
    detail !== undefined && detail !== null && !rail.disabled && rail.only === undefined;
  const openEditor = useDetailTool(detail?.projectId ?? null, drawing, rail.tools, {
    check: check?.onRun,
    help: help?.onOpen,
  });
  // EZD-811 (Settled "X on the plan both places a callout (S03) and opens the editor (S10)"): on the Plan tab the
  // Detail button and its key arm the Detail callout tool (EZD-801's direct open is its hint line's "Open details").
  // EZD-2035: over the cabinet run screen they arm (or disarm) the section line on its elevation instead.
  const openDetail = useMemo(
    () =>
      drawing && openEditor
        ? () => {
            if (drawing.getUi()?.tool === 'cabinets') elevationSection.set(!elevationSection.get());
            else drawing.selectTool('detail-callout');
          }
        : openEditor,
    [openEditor, drawing],
  );
  useCommandKey(bindings, 'detail-callout', detailOn && openDetail);
  // EZD-904: the Reference key does what its button does, while the rail is on.
  const referenceOn =
    reference !== undefined && reference !== null && !rail.disabled && rail.only === undefined;
  useCommandKey(bindings, 'reference', referenceOn && reference?.onToggle);
  // EZD-1708: the Assistant key does what its button does, while the button shows and is on (ToolRail turns a button
  // off while the rail is disabled, pauses it, or keeps only another tool on, as the Reference key's rule).
  const assistantOn =
    !rail.disabled &&
    !(rail.paused ?? []).includes(ASSISTANT_RAIL_TOOL.id) &&
    (rail.only === undefined || rail.only === ASSISTANT_RAIL_TOOL.id);
  useCommandKey(
    bindings,
    'assistant',
    assistant && assistantOn && onScreen(ASSISTANT_RAIL_TOOL) && assistant.onToggle,
  );
  if (!screen && surface && shown !== null && shown.surface !== 'floor' && select !== undefined) {
    const ceiling = ceilingRail(select, rail, bindings);
    return (
      <ToolRail
        top={ceiling.top}
        bottom={bottom}
        activeId={shown.tool ?? 'select'}
        pressedIds={pressedIds}
        busyIds={busyIds}
        onSelect={(id) => {
          if (assistant && id === 'assistant') assistant.onToggle();
          else if (help && id === 'help') help.onOpen();
          else if (check && id === 'check') check.onRun();
          else if (id === 'select') {
            surface.setTool(null);
            selection?.selectTool();
          } else surface.setTool(id as CeilingToolId);
        }}
        disabled={ceiling.disabled}
        only={ceiling.only}
        paused={ceiling.paused}
      />
    );
  }
  return (
    <ToolRail
      top={floorTop}
      // EZD-1008: the order is changed on Plan, where every tool shows.
      onReorder={screen || rail.disabled || rail.only !== undefined ? undefined : onReorder}
      bottom={bottom}
      activeId={screen?.activeId ?? ui?.tool ?? 'select'}
      pressedIds={pressedIds}
      busyIds={busyIds}
      onSelect={(id) => {
        if (screen?.onSelect(id) === true) return;
        if (assistant && id === 'assistant') assistant.onToggle();
        else if (help && id === 'help') help.onOpen();
        else if (check && id === 'check') check.onRun();
        else if (openDetail && id === DETAIL_RAIL_TOOL.id) openDetail();
        else if (reference && id === REFERENCE_RAIL_TOOL.id) reference.onToggle();
        else if (catalog && id === CATALOG_RAIL_TOOL.id) catalog.onToggle();
        else if (surface && id === CEILING_RAIL_TOOL.id) {
          selection?.selectTool();
          surface.setSurface('ceiling');
        } else if (id === 'select') selection?.selectTool();
        else {
          // EZD-1008: a drawing tool pressed on a screen (3D) opens Plan on the floor plan, where the tool is.
          if (screen) surface?.setSurface('floor');
          drawing?.selectTool(id as DrawingToolId);
        }
      }}
      disabled={rail.disabled}
      only={rail.only}
      paused={paused}
    />
  );
}
