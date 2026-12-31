// EZD-1708 (11 Accessibility and input "All icon buttons have labels and tooltips; keyboard shortcuts for rail tools";
// vault/build/assumptions/EZD-1708.md Settled "AC added": "Every rail tool has a default key in EZD-222's key map and
// shows it in its tooltip"). Every button of the Plan rail (with Assistant, Ceiling, Catalog, Detail, Reference,
// Check and Help), the Ceiling view's rail and the Sheets rail carries a key, and its tooltip shows the name and that
// key. Expected keys: the 04 Tool rail table and S05 / EZD-516 Settled "Ceiling tool keys"; the three rail tools 04
// gives no key (Assistant, Garage door, Keynote) take the keys of vault/build/assumptions/EZD-1708.md Open "Keys for
// the rail tools 04 gives none". Markup only (node environment); app/e2e/accessibility.spec.ts reads the real rails.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS, commandForKey } from '../../lib/defaults/shortcuts';
import { catalogFor } from '../../server/messages/catalog';
import { DrawingRail } from '../../editor/tools/DrawingRail';
import { toolForKey } from '../../editor/tools/rail-mode';
import { createSurfaceSetting, isFloorToolKey } from '../../editor/ceiling/surface';
import { editorRail } from '../../editor/selection/selection-controller';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { sheetRailTools } from '../../lazy/sheets-screen/SheetRail';
import { ToolRail } from './ToolRail';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
const noop = () => {};

// Each rail button as [tool id, aria-keyshortcuts, tooltip text], the key hint written after the name as "Name · Key".
function railButtons(html: string): Array<[string, string | null, string]> {
  const out: Array<[string, string | null, string]> = [];
  const re =
    /<button([^>]*data-rail-tool="([a-z0-9-]+)"[^>]*)>.*?<\/button><span[^>]*data-rail-tooltip[^>]*>(.*?)<\/span>/g;
  for (const m of html.matchAll(re)) {
    const keys = /aria-keyshortcuts="([^"]*)"/.exec(m[1]!)?.[1] ?? null;
    out.push([m[2]!, keys, m[3]!.replace(/<kbd[^>]*>(.*?)<\/kbd>/, ' · $1')]);
  }
  return out;
}

// 04 Tool rail "Default key"; EZD-1708 Open row for Assistant, Garage door and Keynote.
const PLAN_KEYS: Record<string, string> = {
  select: 'V',
  move: 'M',
  wall: 'W',
  'room-rect': 'R',
  door: 'D',
  window: 'N',
  // EZD-3057: C is the Plan's Cabinet tool; the Cabinets screen moved to Y.
  cabinet: 'C',
  cabinets: 'Y',
  countertops: 'K',
  fixtures: 'F',
  // EZD-3040b (vault/build/assumptions/EZD-3040b.md): E is the Plan's Devices tool; Electrical moved to Shift+J.
  devices: 'E',
  // EZD-3061: the Plan's Ceiling light (L since EZD-3069) and Floor and ceiling items (Shift+F) tools.
  'ceiling-light': 'L',
  'floor-ceiling-items': 'Shift+F',
  electrical: 'Shift+J',
  ceiling: 'G',
  catalog: 'P',
  dimension: 'Shift+N',
  text: 'T',
  sketch: 'S',
  'detail-callout': 'X',
  'revision-cloud': 'Q',
  reference: 'Shift+R',
  measure: 'Shift+L',
  check: 'Shift+C',
  help: '?',
  assistant: 'Shift+A',
  'garage-door': 'Shift+D',
  // EZD-3062 (vault/build/assumptions/EZD-3062.md): the Cased opening tool.
  'cased-opening': 'Shift+O',
  // EZD-3060 (vault/build/assumptions/EZD-3060.md): the Room line tool.
  'room-line': 'I',
};

const ev = (key: string, shift = false) => ({
  key,
  code: `Key${key.toUpperCase()}`,
  shiftKey: shift,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  defaultPrevented: false,
  target: null,
});

describe('EZD-1708 every rail tool has a default key shown in its tooltip', () => {
  const planTools = () => {
    const spec = editorRail({
      editor: 'ready',
      canEdit: true,
      canvasFailed: false,
      controllerEnabled: true,
    });
    return railToolsWithKeys(spec!.tools, DEFAULT_BINDINGS);
  };

  it('Plan rail: every button, top and bottom, has its 04 key (Assistant Shift+A, Garage door Shift+D)', () => {
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: planTools(), disabled: false }}
        assistant={{ open: false, onToggle: noop }}
        surface={createSurfaceSetting()}
        catalog={{ open: false, onToggle: noop }}
        detail={{ projectId: '00000000-0000-4000-8000-000000000001' }}
        reference={{ on: false, onToggle: noop }}
        check={{ shortcut: 'Shift+C', onRun: noop }}
        help={{ shortcut: '?', onOpen: noop }}
        bindings={DEFAULT_BINDINGS}
      />,
    );
    const buttons = railButtons(html).filter(([id]) => id !== 'more-tools');
    expect(buttons.map(([id]) => id).sort()).toEqual(Object.keys(PLAN_KEYS).sort());
    for (const [id, keys, tip] of buttons) {
      expect(keys, id).toBe(PLAN_KEYS[id]);
      expect(tip, id).toMatch(new RegExp(`^.+ · ${PLAN_KEYS[id]!.replace(/[?+]/g, '\\$&')}$`));
    }
    expect(buttons.find(([id]) => id === 'assistant')?.[2]).toBe('Assistant · Shift+A');
    expect(buttons.find(([id]) => id === 'garage-door')?.[2]).toBe('Garage door · Shift+D');
    expect(buttons.find(([id]) => id === 'cased-opening')?.[2]).toBe('Cased opening · Shift+O');
  });

  it('Ceiling view rail: every ceiling tool, Assistant, Check and Help show a key', () => {
    const surface = createSurfaceSetting();
    surface.setSurface('ceiling');
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: planTools(), disabled: false }}
        assistant={{ open: false, onToggle: noop }}
        surface={surface}
        check={{ shortcut: 'Shift+C', onRun: noop }}
        help={{ shortcut: '?', onOpen: noop }}
        bindings={DEFAULT_BINDINGS}
      />,
    );
    // S05 / vault/build/assumptions/EZD-516.md Settled "Ceiling tool keys".
    const CEILING: Record<string, string> = {
      select: 'V',
      'ceiling-type': 'C',
      beam: 'B',
      'recessed-light': 'L',
      'ceiling-fan': 'F',
      'act-grid': 'A',
      hvac: 'H',
      detector: 'D',
      'low-voltage': 'S',
      'access-panel': 'P',
      soffit: 'O',
      tag: 'T',
      assistant: 'Shift+A',
      check: 'Shift+C',
      help: '?',
    };
    const buttons = railButtons(html);
    expect(buttons.map(([id]) => id).sort()).toEqual(Object.keys(CEILING).sort());
    for (const [id, keys] of buttons) expect(keys, id).toBe(CEILING[id]);
  });

  // EZD-2146 (Q-0932): with Viewport, Title block and Symbol key as board S13Sheets draws them, keys of
  // vault/build/assumptions/EZD-2146.md.
  it('Sheets rail: Select V, Pan H, Viewport Shift+V, Revision cloud Q, Keynote Shift+K, Text T, Callout X, Title block Shift+I, Symbol key Shift+Y', () => {
    const html = render(
      <ToolRail
        top={sheetRailTools(DEFAULT_BINDINGS)}
        bottom={[]}
        activeId="select"
        onSelect={noop}
      />,
    );
    expect(railButtons(html)).toEqual([
      ['select', 'V', 'Select · V'],
      ['pan', 'H', 'Pan · H'],
      ['viewport', 'Shift+V', 'Viewport · Shift+V'],
      ['cloud', 'Q', 'Revision cloud · Q'],
      ['keynote', 'Shift+K', 'Keynote · Shift+K'],
      ['text', 'T', 'Text · T'],
      ['callout', 'X', 'Callout · X'],
      ['title-block', 'Shift+I', 'Title block · Shift+I'],
      ['symbol-key', 'Shift+Y', 'Symbol key · Shift+Y'],
    ]);
  });

  it('the new keys run their tools: Shift+D Garage door, Shift+A Assistant (also on the Ceiling view), Shift+K Keynote', () => {
    expect(toolForKey(ev('D', true) as never, true, DEFAULT_BINDINGS)).toBe('garage-door');
    expect(toolForKey(ev('O', true) as never, true, DEFAULT_BINDINGS)).toBe('cased-opening'); // EZD-3062
    // Plain D stays Door.
    expect(toolForKey(ev('d') as never, true, DEFAULT_BINDINGS)).toBe('door');
    expect(commandForKey(DEFAULT_BINDINGS, ev('A', true))).toBe('assistant');
    // The Ceiling view does not take Assistant's key as a floor tool key (its button is on that rail too).
    expect(isFloorToolKey(ev('A', true) as never, DEFAULT_BINDINGS)).toBe(false);
    expect(commandForKey(DEFAULT_BINDINGS, ev('K', true))).toBe('keynote');
    // Plain K stays Countertops.
    expect(commandForKey(DEFAULT_BINDINGS, ev('k'))).toBe('countertops');
  });
});
