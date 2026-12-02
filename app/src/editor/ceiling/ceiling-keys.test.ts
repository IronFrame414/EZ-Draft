// EZD-516 ceiling tool keys on the Ceiling and Both views (S05 Decision 9; 04 Tool rail "hovering shows a dark tooltip
// with name and shortcut"; S05 States "Rail tools other than Select disabled"). Expected keys:
// vault/build/assumptions/EZD-516.md Settled "Ceiling tool keys" (B Beam, C Ceiling type, T Tag, H HVAC ...).
import { describe, expect, it } from 'vitest';
import type { RailTool } from '../../components/shell/rail-types';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcut-keys';
import { effectiveBindings } from '../../lib/defaults/shortcuts';
import type { ToolKeyEvent } from '../tools/drawing-controller';
import { ceilingRail, ceilingToolKey, isFloorToolKey, isSelectKey } from './surface';

const key = (k: string, over: Partial<ToolKeyEvent> = {}): ToolKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  target: null,
  ...over,
});

const SELECT: RailTool = {
  kind: 'tool',
  id: 'select',
  icon: 'arrow_selector_tool',
  label: 'office.tool.select',
  shortcut: 'V',
};
const WALL = { ...SELECT, id: 'wall' };
const toolsOf = (r: ReturnType<typeof ceilingRail>) =>
  r.top.filter((e): e is RailTool => e.kind === 'tool');

describe('EZD-516 ceiling tool keys', () => {
  it('a ceiling tool key names its tool; V, Esc and a floor tool key do not', () => {
    expect(ceilingToolKey(key('b'))).toBe('beam');
    expect(ceilingToolKey(key('c'))).toBe('ceiling-type');
    expect(ceilingToolKey(key('t'))).toBe('tag');
    expect(ceilingToolKey(key('h'))).toBe('hvac');
    expect(ceilingToolKey(key('v'))).toBeNull();
    expect(ceilingToolKey(key('Escape'))).toBeNull();
    expect(ceilingToolKey(key('w'))).toBeNull();
    expect(isSelectKey(key('v'))).toBe(true);
    // Wall's key is still swallowed on the ceiling.
    expect(isFloorToolKey(key('w'))).toBe(true);
  });

  it('a key already handled, or typed in a field, turns nothing on', () => {
    expect(ceilingToolKey(key('b', { defaultPrevented: true }))).toBeNull();
    const input = { tagName: 'INPUT', isContentEditable: false };
    expect(ceilingToolKey(key('b', { target: input }))).toBeNull();
  });

  it("the company's key is read", () => {
    const bindings = effectiveBindings({ beam: 'J' });
    expect(ceilingToolKey(key('j'), bindings)).toBe('beam');
    expect(ceilingToolKey(key('b'), bindings)).toBeNull();
  });

  it('the ceiling rail shows each tool with its key; a cleared row shows none', () => {
    const standard = { tools: [SELECT, WALL], disabled: false };
    const shown = toolsOf(ceilingRail(SELECT, standard, DEFAULT_BINDINGS));
    expect(shown.map((t) => [t.id, t.shortcut])).toEqual([
      ['select', 'V'],
      ['ceiling-type', 'C'],
      ['beam', 'B'],
      ['recessed-light', 'L'],
      ['ceiling-fan', 'F'],
      ['act-grid', 'A'],
      ['hvac', 'H'],
      ['detector', 'D'],
      ['low-voltage', 'S'],
      ['access-panel', 'P'],
      ['soffit', 'O'],
      ['tag', 'T'],
    ]);
    const cleared = toolsOf(ceilingRail(SELECT, standard, effectiveBindings({ beam: '' })));
    expect(cleared.find((t) => t.id === 'beam')?.shortcut).toBeUndefined();
  });
});
