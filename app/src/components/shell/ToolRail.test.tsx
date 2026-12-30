// EZD-012a · U1, U2, U8: ToolRail markup and CSS (vault/plans/EZD-012a.md Sections 3, 4).
// Sources: 04 Tool rail (names, keys V/C/?, active tool); S03 .rb/.rbon/.tip; Q-0040 (c); Section 3 markup.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ToolRail } from './index';
import { moveRailTool, nextRailOrder, orderRailTools, type RailEntry, type RailTool } from './rail-types';
import { DRAWING_RAIL_TOOLS } from '../../editor/tools';

const here = path.dirname(fileURLToPath(import.meta.url));
const fn = () => {};

function render(ui: ReactElement): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
}

const select: RailTool = {
  kind: 'tool',
  id: 'select',
  icon: 'arrow_selector_tool',
  label: 'office.tool.select',
  shortcut: 'V',
};
const cabinets: RailTool = {
  kind: 'tool',
  id: 'cabinets',
  icon: 'kitchen',
  label: 'office.tool.cabinets',
  shortcut: 'C',
};
const help: RailTool = {
  kind: 'tool',
  id: 'help',
  icon: 'help',
  label: 'office.tool.help',
  shortcut: '?',
};
const top: RailEntry[] = [select, { kind: 'separator' }, cabinets];

const count = (s: string, needle: string) => s.split(needle).length - 1;
const buttonFor = (html: string, id: string) => {
  const m = html.match(new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>`));
  return m ? m[0] : '';
};

describe('EZD-012a ToolRail markup', () => {
  it('EZD-012a done when: U1 (a) rail markup with the active tool pressed', () => {
    const html = render(<ToolRail top={top} bottom={[help]} activeId="select" onSelect={fn} />);
    expect(count(html, '<nav')).toBe(1);
    expect(html).toMatch(/<nav[^>]*data-shell-region="rail"/);
    expect(html).toMatch(/<nav[^>]*aria-label="Tools"/);
    expect(count(html, '<button')).toBe(3);
    expect(count(html, 'type="button"')).toBe(3);
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(count(html, 'aria-pressed="false"')).toBe(2);
    expect(buttonFor(html, 'select')).toContain('aria-pressed="true"');
    expect(buttonFor(html, 'cabinets')).toContain('aria-pressed="false"');
    expect(buttonFor(html, 'help')).toContain('aria-pressed="false"');
    expect(buttonFor(html, 'select')).toContain('aria-label="Select"');
    expect(buttonFor(html, 'cabinets')).toContain('aria-label="Cabinets"');
    expect(buttonFor(html, 'help')).toContain('aria-label="Help"');
    expect(buttonFor(html, 'select')).toContain('aria-keyshortcuts="V"');
    expect(buttonFor(html, 'cabinets')).toContain('aria-keyshortcuts="C"');
    expect(buttonFor(html, 'help')).toContain('aria-keyshortcuts="?"');
    expect(count(html, '<svg')).toBe(3);
    expect(count(html, 'width="21"')).toBe(3);
    for (const n of ['arrow_selector_tool', 'kitchen', 'help']) {
      expect(html).toContain(`<use href="#ez-icon-${n}"`);
    }
    expect(count(html, 'role="separator"')).toBe(1);
    expect(html).toMatch(/<span(?=[^>]*data-rail="separator")(?=[^>]*role="separator")[^>]*>/);
    const iSel = html.indexOf('data-rail-tool="select"');
    const iSep = html.indexOf('role="separator"');
    const iCab = html.indexOf('data-rail-tool="cabinets"');
    const iTop = html.indexOf('data-rail="top"');
    const iBot = html.indexOf('data-rail="bottom"');
    const iHelp = html.indexOf('data-rail-tool="help"');
    expect(iSel).toBeLessThan(iSep);
    expect(iSep).toBeLessThan(iCab);
    expect(iTop).toBeGreaterThan(-1);
    expect(iTop).toBeLessThan(iBot);
    expect(iSel).toBeGreaterThan(iTop);
    expect(iCab).toBeLessThan(iBot);
    expect(iHelp).toBeGreaterThan(iBot);
    const tips = [...html.matchAll(/<span[^>]*data-rail-tooltip=""[^>]*>(.*?)<\/span>/g)];
    expect(count(html, 'data-rail-tooltip')).toBe(3);
    expect(tips).toHaveLength(3);
    for (const t of tips) expect(t[0]).toContain('aria-hidden="true"');
    expect(tips[0][1]).toMatch(/^Select<kbd[^>]*>V<\/kbd>$/);
    expect(tips[1][1]).toMatch(/^Cabinets<kbd[^>]*>C<\/kbd>$/);
    expect(tips[2][1]).toMatch(/^Help<kbd[^>]*>\?<\/kbd>$/);
  });

  it('EZD-012a done when: U1 (b) activeId null presses no tool', () => {
    const html = render(<ToolRail top={top} bottom={[help]} activeId={null} onSelect={fn} />);
    expect(count(html, 'aria-pressed="true"')).toBe(0);
    expect(count(html, 'aria-pressed="false"')).toBe(3);
  });

  it('U2 empty rail renders both groups and no button, separator or tooltip', () => {
    const html = render(<ToolRail top={[]} bottom={[]} activeId={null} onSelect={fn} />);
    expect(html).toMatch(/<nav[^>]*data-shell-region="rail"/);
    expect(html).toMatch(/<nav[^>]*aria-label="Tools"/);
    expect(html).toContain('data-rail="top"');
    expect(html).toContain('data-rail="bottom"');
    expect(count(html, '<button')).toBe(0);
    expect(count(html, 'role="separator"')).toBe(0);
    expect(count(html, 'data-rail-tooltip')).toBe(0);
  });
});

const squash = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .trim();

describe('EZD-012a ToolRail CSS', () => {
  it('U8 40 px buttons, cobalt active tool, dark tooltip only on hover or focus', () => {
    const css = squash(readFileSync(path.join(here, 'ToolRail.module.css'), 'utf8'));
    const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((r) => ({
      sel: squash(r[1]),
      decls: r[2]
        .split(';')
        .map((d) => squash(d))
        .filter((d) => d.length > 0),
    }));
    const block = (sel: string) => rules.find((r) => r.sel === sel)?.decls ?? [];
    const tool = block('.tool');
    for (const d of [
      'width: 40px',
      'height: 40px',
      'border-radius: var(--ez-radius-8)',
      'background: transparent',
      'color: var(--ez-slate-700)',
    ]) {
      expect(tool).toContain(d);
    }
    expect(block('.tool:hover')).toContain('background: var(--ez-hover)');
    const pressedSel = ".tool[aria-pressed='true'], .tool[aria-pressed='true']:hover";
    const pressed = block(pressedSel);
    expect(pressed).toContain('background: var(--ez-cobalt)');
    expect(pressed).toContain('color: var(--ez-surface)');
    const idx = (s: string) => rules.findIndex((r) => r.sel === s);
    expect(idx('.tool:hover')).toBeGreaterThan(-1);
    expect(idx(pressedSel)).toBeGreaterThan(idx('.tool:hover'));
    const tip = block('.tip');
    for (const d of [
      'display: none',
      'position: absolute',
      'left: 52px',
      'font-size: var(--ez-text-12)',
      'background: var(--ez-ink)',
      'color: var(--ez-surface)',
      'border-radius: var(--ez-radius-6)',
    ]) {
      expect(tip).toContain(d);
    }
    expect(tip.join(';')).not.toContain('pointer-events');
    // Q-0245 (b): hover half inside @media (hover: hover), focus rule outside (EZD-014b).
    expect(block('.slot:hover .tip')).toContain('display: flex');
    expect(block('.tool:focus-visible + .tip')).toContain('display: flex');
    expect(rules.filter((r) => r.sel.includes('.tip'))).toHaveLength(3);
    const key = block('.key');
    expect(key).toContain('font-family: var(--ez-font-mono)');
    expect(key).toContain('color: var(--ez-border-hover)');
  });
});

describe('EZD-210b ToolRail disabled', () => {
  it('R1 disabled renders every button disabled; without it nothing is disabled; the CSS greys it', () => {
    const drawing = [...DRAWING_RAIL_TOOLS];
    const off = render(
      <ToolRail top={drawing} bottom={[]} activeId={null} onSelect={fn} disabled />,
    );
    // EZD-650: 11 with the Garage door tool. EZD-3062: 12 with the Cased opening tool. EZD-3057: 13 with Cabinet.
    // EZD-3040b: 14 with Devices. EZD-3060: 15 with Room line. EZD-3061: 17 with Ceiling light, Floor and ceiling items.
    expect(count(off, '<button')).toBe(17);
    expect(count(off, 'disabled=""')).toBe(17);
    const on = render(<ToolRail top={drawing} bottom={[]} activeId={null} onSelect={fn} />);
    expect(count(on, '<button')).toBe(17);
    expect(count(on, 'disabled=""')).toBe(0);
    const css = squash(readFileSync(path.join(here, 'ToolRail.module.css'), 'utf8'));
    const rule = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].find(
      (r) => squash(r[1]) === ".tool:disabled, .tool[aria-pressed='true']:disabled",
    );
    expect(rule).toBeDefined();
    const decls = rule![2]
      .split(';')
      .map((d) => squash(d))
      .filter((d) => d.length > 0);
    expect(decls).toContain('background: transparent');
    expect(decls).toContain('color: var(--ez-slate-300)');
    expect(decls).toContain('cursor: default');
  });
});

// EZD-5603a T21 (vault/plans/EZD-5603a.md section 4; AC-EZD-5603-1; board S03cAIAssistant.dc.html:83; Decided
// "Rail button"). The tool is imported inside the test so the describes above keep running.
describe('EZD-5603a ToolRail assistant toggle', () => {
  const tipOf = (html: string, id: string) => {
    const at = html.indexOf(`data-rail-tool="${id}"`);
    const m = /<span[^>]*data-rail-tooltip=""[^>]*>([\s\S]*?)<\/span>/.exec(html.slice(at));
    return m ? m[1]! : '';
  };

  it('T21 pressedIds presses the assistant button; no shortcut; tooltip is "Assistant" alone', async () => {
    const { ASSISTANT_RAIL_TOOL } = await import('../../editor/assistant/assistant-ui');
    const on = render(
      <ToolRail
        top={top}
        bottom={[ASSISTANT_RAIL_TOOL]}
        activeId="select"
        pressedIds={['assistant']}
        onSelect={fn}
      />,
    );
    const btn = buttonFor(on, 'assistant');
    expect(btn).toContain('aria-pressed="true"');
    expect(btn).not.toContain('aria-keyshortcuts');
    expect(tipOf(on, 'assistant')).toBe('Assistant');
    expect(tipOf(on, 'assistant')).not.toContain('<kbd');
    expect(buttonFor(on, 'select')).toContain('aria-pressed="true"');

    const off = render(
      <ToolRail top={top} bottom={[ASSISTANT_RAIL_TOOL]} activeId="select" onSelect={fn} />,
    );
    expect(buttonFor(off, 'assistant')).toContain('aria-pressed="false"');
    expect(buttonFor(off, 'select')).toContain('aria-pressed="true"');
  });
});

describe('EZD-225 ToolRail paused tools', () => {
  it('EZD-225 U2 paused tools are disabled and marked; the others stay on', () => {
    const html = render(
      <ToolRail top={top} bottom={[help]} activeId="select" onSelect={fn} paused={['cabinets']} />,
    );
    const paused = buttonFor(html, 'cabinets');
    expect(paused).toMatch(/data-rail-paused=""/);
    expect(paused).toMatch(/disabled=""/);
    for (const id of ['select', 'help']) {
      expect(buttonFor(html, id)).not.toMatch(/data-rail-paused/);
      expect(buttonFor(html, id)).not.toMatch(/disabled=""/);
    }
    const none = render(<ToolRail top={top} bottom={[help]} activeId="select" onSelect={fn} />);
    expect(none).not.toMatch(/data-rail-paused/);
  });

  it('EZD-225 U2 CSS: a paused tool shows at 55% in its own colour (board S06 line 93)', () => {
    const css = readFileSync(path.join(here, 'ToolRail.module.css'), 'utf8');
    const rule = css.match(/\.tool\[data-rail-paused\]\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/opacity:\s*0?\.55;/);
    expect(rule![1]).toMatch(/color:\s*var\(--ez-slate-700\);/);
  });
});

// EZD-230 (Q-0038 "each user can set the order of the tools on the rail"; Q-0122).
describe('EZD-230 rail order', () => {
  it('orderRailTools: listed tools first in the list order, the rest in default order, unknown ids skipped', () => {
    const tools = ['select', 'move', 'wall', 'door'].map((id) => ({ id }));
    expect(orderRailTools(tools, []).map((t) => t.id)).toEqual(['select', 'move', 'wall', 'door']);
    expect(orderRailTools(tools, ['door', 'nope', 'select']).map((t) => t.id)).toEqual([
      'door',
      'select',
      'move',
      'wall',
    ]);
  });

  it('moveRailTool moves one id to a place, clamped; nextRailOrder keeps ids this rail does not show', () => {
    expect(moveRailTool(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveRailTool(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveRailTool(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveRailTool(['a', 'b', 'c'], 'c', 9)).toEqual(['a', 'b', 'c']);
    expect(nextRailOrder(['select', 'measure'], ['wall', 'measure', 'select'])).toEqual([
      'select',
      'measure',
      'wall',
    ]);
  });

  it('only the top tools are movable slots', () => {
    const html = render(<ToolRail top={top} bottom={[help]} activeId="select" onSelect={fn} onReorder={fn} />);
    expect(count(html, 'data-rail-slot')).toBe(top.filter((e) => e.kind === 'tool').length);
    expect(html).not.toMatch(/data-rail-slot=""[^>]*>\s*<button[^>]*data-rail-tool="help"/);
  });

  // EZD-2078 (AC-EZD-2078-2): the tool whose panel is still being downloaded is marked busy, and only that one.
  it('EZD-2078 busyIds marks the assistant button aria-busy; without it no tool is busy', async () => {
    const { ASSISTANT_RAIL_TOOL } = await import('../../editor/assistant/assistant-ui');
    const busy = render(
      <ToolRail
        top={top}
        bottom={[ASSISTANT_RAIL_TOOL]}
        activeId="select"
        busyIds={['assistant']}
        onSelect={fn}
      />,
    );
    expect(buttonFor(busy, 'assistant')).toContain('aria-busy="true"');
    expect(buttonFor(busy, 'assistant')).toContain('aria-pressed="false"');
    expect(count(busy, 'aria-busy')).toBe(1);

    const idle = render(
      <ToolRail top={top} bottom={[ASSISTANT_RAIL_TOOL]} activeId="select" onSelect={fn} />,
    );
    expect(count(idle, 'aria-busy')).toBe(0);
  });
});

// EZD-2137 (AC-EZD-2137-2): the cause of More tools sitting under the Assistant button on the GitHub iPad run, and
// why it showed there and not on the lanes, are written in the ticket's assumptions file with the evidence.
describe('EZD-2137 the cause is written down with its evidence', () => {
  it('AC-EZD-2137-2: vault/build/assumptions/EZD-2137.md names the cause, the runner difference and the CI evidence', () => {
    const text = readFileSync(
      path.resolve(here, '../../../../vault/build/assumptions/EZD-2137.md'),
      'utf8',
    );
    const rows = text.split('\n').filter((line) => line.startsWith('| EZD-2137 |'));
    const cause = rows.find((r) =>
      r.includes('what made More tools sit under the Assistant button'),
    );
    const runner = rows.find((r) =>
      r.includes('why did it show on the GitHub runner and not on the lanes'),
    );
    expect(cause).toBeDefined();
    expect(runner).toBeDefined();
    // The evidence: the CI run, its failure line and its screenshot (ticket spec_ref: run 48882865710).
    expect(cause).toContain('48882865710');
    expect(cause).toContain(
      'BUTTON "More tools" covered at center 44x44 by BUTTON "Assistant" at 44,539',
    );
    expect(cause).toContain('test-failed-1.png');
  });
});
