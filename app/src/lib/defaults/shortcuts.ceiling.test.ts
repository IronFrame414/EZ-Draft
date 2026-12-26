// EZD-516 ceiling tool keys (S05 Controls "Keyboard shortcuts: V for Select; other ceiling tool shortcuts as set in
// company settings under Defaults"; S05 Decision 9 "V for Select stays"). Expected keys: vault/build/assumptions/
// EZD-516.md Settled "Ceiling tool keys": C Ceiling type, B Beam, L Recessed light, F Fan, A Acoustical grid, H HVAC,
// D Detector, S Speaker/low voltage, P Access panel, O Soffit/tray/coffer, T Tag; "V, Shift+C and ? stay"; "Free
// because mode rails show only their own tools".
import { describe, expect, it } from 'vitest';
import { ceilingToolForKey, type KeyEventLike } from './shortcut-keys';
import {
  DEFAULT_BINDINGS,
  SHORTCUT_COMMANDS,
  checkOverrides,
  commandForKey,
  effectiveBindings,
  refuseKey,
  resolveOverrides,
} from './shortcuts';

const ev = (key: string, over: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...over,
});

const SETTLED: Record<string, string> = {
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
};

describe('EZD-516 ceiling tool keys', () => {
  it('every ceiling rail tool has its settled default key and a row named as the rail names it', () => {
    for (const [id, key] of Object.entries(SETTLED)) {
      expect(DEFAULT_BINDINGS[id], id).toBe(key);
      expect(effectiveBindings({})[id], id).toBe(key);
      expect(ceilingToolForKey(DEFAULT_BINDINGS, ev(key.toLowerCase())), id).toBe(id);
    }
    const rows = SHORTCUT_COMMANDS.filter((c) => c.scope === 'ceiling');
    expect(rows.map((c) => c.id)).toEqual(Object.keys(SETTLED));
    expect(rows.find((c) => c.id === 'beam')?.label).toBe('office.ceiling.tool.beam');
    expect(rows.find((c) => c.id === 'act-grid')?.label).toBe('office.ceiling.tool.act_grid');
  });

  it('V, Shift+C and ? stay: they turn no ceiling tool on', () => {
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('v'))).toBeNull();
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('?', { shiftKey: true }))).toBeNull();
    // Shift+C is Check, not Ceiling type; a shifted letter no command has runs the plain letter's tool.
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('C', { shiftKey: true }))).toBeNull();
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('B', { shiftKey: true }))).toBe('beam');
    // Ctrl+C is Copy; a key no ceiling tool has is nothing.
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('c', { ctrlKey: true }))).toBeNull();
    expect(ceilingToolForKey(DEFAULT_BINDINGS, ev('w'))).toBeNull();
  });

  // EZD-3057: C is the Plan's Cabinet tool now (the Cabinets screen moved to Y).
  it('the floor plan still reads its own tools: C is Cabinet, and B is no command there', () => {
    expect(commandForKey(DEFAULT_BINDINGS, ev('c'))).toBe('cabinet');
    expect(commandForKey(DEFAULT_BINDINGS, ev('d'))).toBe('door');
    expect(commandForKey(DEFAULT_BINDINGS, ev('b'))).toBeNull();
  });

  it('the default map has no clash, and a ceiling key may match a floor tool key', () => {
    expect(checkOverrides({})).toBeNull();
    // Wall is not on the ceiling rail, so Beam may take W and Wall may take B.
    expect(refuseKey(DEFAULT_BINDINGS, 'beam', 'W')).toBeNull();
    expect(refuseKey(DEFAULT_BINDINGS, 'wall', 'B')).toBeNull();
    expect(checkOverrides({ beam: 'W' })).toBeNull();
  });

  it('a ceiling key may not match another ceiling tool or a key that stays on the ceiling', () => {
    expect(refuseKey(DEFAULT_BINDINGS, 'beam', 'C')).toBe('used');
    expect(refuseKey(DEFAULT_BINDINGS, 'beam', 'V')).toBe('used');
    expect(refuseKey(DEFAULT_BINDINGS, 'beam', '?')).toBe('used');
    expect(refuseKey(DEFAULT_BINDINGS, 'select', 'B')).toBe('used');
    expect(checkOverrides({ beam: 'C' })).toBe('used');
    expect(checkOverrides({ beam: 'V' })).toBe('used');
  });

  it('a stored key the owner set wins: Select on B reads Beam as cleared, and B then selects', () => {
    expect(resolveOverrides({ select: 'B' })).toEqual({ select: 'B', beam: '' });
    const bindings = effectiveBindings({ select: 'B' });
    expect(bindings.beam).toBe('');
    expect(ceilingToolForKey(bindings, ev('b'))).toBeNull();
    expect(commandForKey(bindings, ev('b'))).toBe('select');
  });

  it("the owner's key for a ceiling tool is the one that turns it on", () => {
    const bindings = effectiveBindings({ beam: 'J' });
    expect(ceilingToolForKey(bindings, ev('j'))).toBe('beam');
    expect(ceilingToolForKey(bindings, ev('b'))).toBeNull();
  });
});
