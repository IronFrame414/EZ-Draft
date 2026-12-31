// EZD-3069 (2.5D build spec "Input and editing > Editing": "Shortcuts: V select, W wall, D door, N window, C cabinet,
// L light, E electrical"; ticket record: L runs the Plan's Ceiling light tool, Dimension moves to Shift+N, the Ceiling
// view's own L stays the recessed light, a company's saved map is kept as saved; vault/build/assumptions/EZD-3069.md).
import { describe, expect, it } from 'vitest';
import { ceilingToolForKey, bindingsOf } from './shortcut-keys';
import {
  DEFAULT_BINDINGS,
  SHORTCUT_COMMANDS,
  checkOverrides,
  commandForKey,
  effectiveBindings,
  overridesOf,
  resetToDefaultMap,
  usedBy,
} from './shortcuts';
import { effectiveValue } from './values';
import { toolForKey } from '../../editor/tools/rail-mode';

const ev = (key: string, shift = false) => ({
  key,
  shiftKey: shift,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
});
const toolEv = (key: string, shift = false) => ({ ...ev(key, shift), defaultPrevented: false, target: null });

describe('EZD-3069 AC-EZD-3069-1 the Plan keys with the default map', () => {
  it('L starts the Ceiling light tool and Shift+N starts Dimension', () => {
    expect(commandForKey(DEFAULT_BINDINGS, ev('l'))).toBe('ceiling-light');
    expect(commandForKey(DEFAULT_BINDINGS, ev('N', true))).toBe('dimension');
    expect(toolForKey(toolEv('l'), true)).toBe('ceiling-light');
    expect(toolForKey(toolEv('N', true), true)).toBe('dimension');
    // Shift+L stays Measure, Shift+D Garage door; Shift+G no longer has a command and runs G, Ceiling.
    expect(commandForKey(DEFAULT_BINDINGS, ev('L', true))).toBe('measure');
    expect(commandForKey(DEFAULT_BINDINGS, ev('D', true))).toBe('garage-door');
    expect(commandForKey(DEFAULT_BINDINGS, ev('G', true))).toBe('ceiling');
  });

  it('V, W, D, N, C and E run Select, Wall, Door, Window, Cabinet and Electrical (the Devices tool)', () => {
    const want: [string, string][] = [
      ['v', 'select'],
      ['w', 'wall'],
      ['d', 'door'],
      ['n', 'window'],
      ['c', 'cabinet'],
      ['e', 'devices'],
    ];
    for (const [key, command] of want) expect(commandForKey(DEFAULT_BINDINGS, ev(key)), key).toBe(command);
    for (const [key, tool] of want.slice(1)) expect(toolForKey(toolEv(key), true), key).toBe(tool);
  });

  it("the Ceiling view's own L is still the recessed light", () => {
    expect(DEFAULT_BINDINGS['recessed-light']).toBe('L');
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('l'))).toBe('recessed-light');
  });
});

describe('EZD-3069 AC-EZD-3069-2 Reset to default and no shared default key', () => {
  it('Reset to default map gives L back to Ceiling light and Shift+N back to Dimension', () => {
    // The table's row resets clear both rows ('' is "Not set"); Reset to default map fills them again
    // (ShortcutsTable: put(resetToDefaultMap(bindings)) stores overridesOf of the result).
    const cleared = effectiveBindings({ 'ceiling-light': '', dimension: '' });
    expect(cleared['ceiling-light']).toBe('');
    expect(cleared.dimension).toBe('');
    const reset = resetToDefaultMap(cleared);
    expect(reset['ceiling-light']).toBe('L');
    expect(reset.dimension).toBe('Shift+N');
    expect(overridesOf(reset)).toEqual({});
  });

  it('no two commands share a default key in a view', () => {
    expect(checkOverrides({})).toBeNull();
    for (const c of SHORTCUT_COMMANDS) expect(usedBy(DEFAULT_BINDINGS, c.id, c.defaultKey), c.id).toBeNull();
    const shiftN = SHORTCUT_COMMANDS.filter((c) => c.defaultKey === 'Shift+N').map((c) => c.id);
    expect(shiftN).toEqual(['dimension']);
  });
});

describe('EZD-3069 AC-EZD-3069-3 a saved map is kept as saved', () => {
  it('a company whose saved map sets Dimension to another key keeps it', () => {
    const stored = { keyboard_shortcuts: { dimension: 'Shift+X' } };
    expect(effectiveValue('keyboard_shortcuts', stored)).toEqual({ dimension: 'Shift+X' });
    const b = bindingsOf(effectiveValue('keyboard_shortcuts', stored));
    expect(b.dimension).toBe('Shift+X');
    expect(commandForKey(b, ev('X', true))).toBe('dimension');
    expect(commandForKey(b, ev('l'))).toBe('ceiling-light');
    expect(effectiveBindings(stored.keyboard_shortcuts).dimension).toBe('Shift+X');
  });

  it('a saved map that gives Dimension L keeps it; Ceiling light then reads Not set', () => {
    const stored = { keyboard_shortcuts: { dimension: 'L' } };
    const b = effectiveBindings(stored.keyboard_shortcuts);
    expect(b.dimension).toBe('L');
    expect(b['ceiling-light']).toBe('');
    expect(commandForKey(bindingsOf(effectiveValue('keyboard_shortcuts', stored)), ev('l'))).toBe('dimension');
  });
});
