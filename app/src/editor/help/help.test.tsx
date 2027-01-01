// EZD-222 (AC-EZD-222-1 "Rebinding the Wall key changes the tool shortcut and tooltip"; 04 Tool rail "hovering shows
// a dark tooltip with name and shortcut", "Help | ? | Shortcuts and help"; S03 Help "Rail, bottom | Opens help and
// shortcut list"). Markup only (node environment); the browser test clicks through.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ToolRail } from '../../components/shell/ToolRail';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS, effectiveBindings } from '../../lib/defaults/shortcuts';
import { catalogFor } from '../../server/messages/catalog';
import { DRAWING_RAIL_TOOLS } from '../tools/tool-defs';
import { DrawingRail } from '../tools/DrawingRail';
import { createSurfaceSetting } from '../ceiling/surface';
import { editorRail } from '../selection/selection-controller';
import { HelpPanel } from './HelpPanel';
import { railToolsWithKeys } from './rail-keys';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
const slotFor = (html: string, id: string) =>
  new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>.*?</button><span[^>]*data-rail-tooltip[^>]*>(.*?)</span>`).exec(
    html,
  );
const noop = () => {};

describe('EZD-222 rail keys', () => {
  it('AC-EZD-222-1: Wall moved to B shows B in its tooltip and key hint; the others keep theirs', () => {
    const tools = railToolsWithKeys(DRAWING_RAIL_TOOLS, effectiveBindings({ wall: 'B' }));
    const html = render(<ToolRail top={tools} bottom={[]} activeId={null} onSelect={noop} />);
    const wall = slotFor(html, 'wall');
    expect(wall?.[0]).toContain('aria-keyshortcuts="B"');
    expect(wall?.[1]).toMatch(/^Wall<kbd[^>]*>B<\/kbd>$/);
    expect(slotFor(html, 'room-rect')?.[1]).toMatch(/^Room rectangle<kbd[^>]*>R<\/kbd>$/);
  });

  it('a cleared row shows no key; the default map keeps the 04 keys', () => {
    const cleared = railToolsWithKeys(DRAWING_RAIL_TOOLS, effectiveBindings({ wall: '' }));
    expect(cleared.find((t) => t.id === 'wall')?.shortcut).toBeUndefined();
    const plain = railToolsWithKeys(DRAWING_RAIL_TOOLS, DEFAULT_BINDINGS);
    expect(plain.map((t) => [t.id, t.shortcut])).toEqual([
      ['move', 'M'],
      ['wall', 'W'],
      ['room-line', 'I'], // EZD-3060: the Room line tool, next to Wall
      ['room-rect', 'R'],
      ['door', 'D'],
      ['window', 'N'],
      ['fixtures', 'F'],
      ['dimension', 'Shift+N'], // EZD-3069
      ['text', 'T'],
      ['sketch', 'S'],
      ['revision-cloud', 'Q'],
      ['cabinet', 'C'], // EZD-3057: the Plan's Cabinet tool, first of the rail's end group
      ['cased-opening', 'Shift+O'], // EZD-3062 (vault/build/assumptions/EZD-3062.md)
      ['garage-door', 'Shift+D'], // EZD-1708: every rail tool has a default key (EZD-650 gave it none)
      ['devices', 'E'], // EZD-3040b: the Plan's Devices tool (vault/build/assumptions/EZD-3040b.md)
      ['ceiling-light', 'L'], // EZD-3061, EZD-3069: the Plan's Ceiling light tool, L
      ['floor-ceiling-items', 'Shift+F'], // EZD-3061: the Floor and ceiling items tool, last
    ]);
  });
});

describe('EZD-222 Help', () => {
  it('the Help button is last at the bottom of the rail with its key', () => {
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: DRAWING_RAIL_TOOLS, disabled: false }}
        assistant={{ open: false, onToggle: noop }}
        help={{ shortcut: '?', onOpen: noop }}
      />,
    );
    const bottom = /data-rail="bottom">(.*)<\/div><\/nav>/.exec(html)?.[1] ?? '';
    const ids = [...bottom.matchAll(/data-rail-tool="([a-z-]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['assistant', 'help']);
    expect(slotFor(html, 'help')?.[1]).toMatch(/^Help<kbd[^>]*>\?<\/kbd>$/);
  });

  it('lists every command with the company key, Not set for a cleared row', () => {
    const html = render(
      <HelpPanel bindings={effectiveBindings({ wall: 'B', door: '' })} onClose={noop} />,
    );
    expect(html).toContain('role="dialog"');
    const rows = [
      ...html.matchAll(/data-command="([a-z0-9-]+)"><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd>/g),
    ].map((m) => [m[1], m[2], m[3]]);
    expect(rows).toContainEqual(['wall', 'Wall', 'B']);
    expect(rows).toContainEqual(['door', 'Door', 'Not set']);
    expect(rows).toContainEqual(['measure', 'Measure', 'Shift+L']);
    expect(rows).toContainEqual(['help', 'Help', '?']);
    expect(rows).toContainEqual(['redo', 'Redo', 'Ctrl+Shift+Z']);
    // EZD-230: the full key map (04 rail table, Pan, Look up, tabs 1 to 4, the edit keys and Save).
    expect(rows).toContainEqual(['reference', 'Reference', 'Shift+R']);
    // EZD-3068: the tab keys follow the header's six tabs, so 3D is 3.
    expect(rows).toContainEqual(['tab-3d', '3D tab', '3']);
    // EZD-516 (S05 Decision 9): and the eleven ceiling rail tools, 34 + 11.
    expect(rows).toContainEqual(['beam', 'Beam', 'B']);
    // EZD-1003: and the four walk movement keys, 45 + 4.
    expect(rows).toContainEqual(['walk-forward', 'Walk forward', 'W']);
    // EZD-1708: 49 + Assistant, Garage door and Keynote. EZD-2146: + Viewport, Title block, Symbol key.
    // EZD-3062: + Cased opening.
    expect(rows).toContainEqual(['cased-opening', 'Cased opening', 'Shift+O']);
    // EZD-3057: + the Plan's Cabinet tool (C); the Cabinets screen moved to Y.
    expect(rows).toContainEqual(['cabinet', 'Cabinet', 'C']);
    expect(rows).toContainEqual(['cabinets', 'Cabinets', 'Y']);
    // EZD-3040b: + the Plan's Devices tool (E); Electrical moved to Shift+J.
    expect(rows).toContainEqual(['devices', 'Devices', 'E']);
    expect(rows).toContainEqual(['electrical', 'Electrical', 'Shift+J']);
    // EZD-3060: + the Plan's Room line tool (I).
    expect(rows).toContainEqual(['room-line', 'Room line', 'I']);
    // EZD-3061: + the Plan's Ceiling light (L since EZD-3069) and Floor and ceiling items (Shift+F) tools.
    expect(rows).toContainEqual(['ceiling-light', 'Ceiling light', 'L']);
    expect(rows).toContainEqual(['floor-ceiling-items', 'Floor and ceiling items', 'Shift+F']);
    // EZD-3068: + the Elevation and Takeoff tab keys.
    expect(rows).toHaveLength(63);
  });
});

// EZD-230 (AC-EZD-230-1 "Every rail tool that is shown shows its default key in its tooltip"; 04 Tool rail table,
// the keys written out here; Q-0038 per-user order). The rail the editor shows an editor, with the Ceiling tool.
describe('EZD-230 full rail', () => {
  const SPEC_KEYS: Record<string, string> = {
    select: 'V', move: 'M', wall: 'W', 'room-rect': 'R', door: 'D', window: 'N', cabinets: 'Y', countertops: 'K',
    // EZD-3057: C is the Plan's Cabinet tool; the Cabinets screen moved to Y.
    cabinet: 'C',
    // EZD-3040b: E is the Plan's Devices tool; Electrical moved to Shift+J.
    devices: 'E',
    // EZD-3061: the Plan's Ceiling light and Floor and ceiling items tools.
    'ceiling-light': 'L',
    'floor-ceiling-items': 'Shift+F',
    // EZD-3060: I is the Plan's Room line tool (vault/build/assumptions/EZD-3060.md).
    'room-line': 'I',
    fixtures: 'F', electrical: 'Shift+J', ceiling: 'G', catalog: 'P', dimension: 'Shift+N', text: 'T', sketch: 'S',
    'detail-callout': 'X', 'revision-cloud': 'Q', reference: 'Shift+R', markup: 'Shift+M',
    'supplier-markup': 'Shift+S', measure: 'Shift+L', check: 'Shift+C', help: '?',
  };
  const editorTools = () => {
    const spec = editorRail({ editor: 'ready', canEdit: true, canvasFailed: false, controllerEnabled: true });
    return railToolsWithKeys(spec!.tools, DEFAULT_BINDINGS);
  };
  const shown = (html: string) => [...html.matchAll(/data-rail-tool="([a-z0-9-]+)"/g)].map((m) => m[1]!);

  it('AC-EZD-230-1: every shown rail tool with a 04 key shows that key in its tooltip, Ceiling G included', () => {
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: editorTools(), disabled: false }}
        surface={createSurfaceSetting()}
        assistant={{ open: false, onToggle: noop }}
        help={{ shortcut: '?', onOpen: noop }}
        bindings={DEFAULT_BINDINGS}
      />,
    );
    const ids = shown(html);
    expect(ids).toContain('ceiling');
    // Assistant is not in the 04 table and has no default key (vault/build/assumptions.md EZD-230); nor is the Garage
    // door tool (EZD-650, vault/build/assumptions/EZD-650.md), nor the Cased opening tool (EZD-3062).
    for (const id of ids.filter((x) => x !== 'assistant' && x !== 'garage-door' && x !== 'cased-opening')) {
      expect(SPEC_KEYS[id], id).toBeDefined();
      const tip = slotFor(html, id)?.[1] ?? '';
      expect(tip, id).toMatch(new RegExp(`<kbd[^>]*>${SPEC_KEYS[id]!.replace(/[?+]/g, '\\$&')}</kbd>$`));
    }
    // Tools not built yet are not on the rail (phase-02.md EZD-230); Dimension and Text are built (EZD-216), Revision cloud too (EZD-232).
    for (const id of ['catalog', 'detail-callout', 'reference', 'markup']) {
      expect(ids, id).not.toContain(id);
    }
  });

  it('a rebound Ceiling key shows in its tooltip', () => {
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: editorTools(), disabled: false }}
        surface={createSurfaceSetting()}
        bindings={effectiveBindings({ ceiling: 'J' })}
      />,
    );
    expect(slotFor(html, 'ceiling')?.[1]).toMatch(/^Ceiling<kbd[^>]*>J<\/kbd>$/);
  });

  it("the user's order puts the listed tools first and keeps the rest in default order", () => {
    const html = render(
      <DrawingRail
        drawing={null}
        selection={null}
        rail={{ tools: editorTools(), disabled: false }}
        surface={createSurfaceSetting()}
        bindings={DEFAULT_BINDINGS}
        order={['ceiling', 'wall', 'not-a-tool']}
        onReorder={noop}
      />,
    );
    const top = shown(/data-rail="top">(.*?)<\/div><div[^>]*data-rail="bottom"/.exec(html)?.[1] ?? '');
    expect(top.slice(0, 4)).toEqual(['ceiling', 'wall', 'select', 'move']);
    expect(top).toHaveLength(editorTools().length + 1);
  });
});
