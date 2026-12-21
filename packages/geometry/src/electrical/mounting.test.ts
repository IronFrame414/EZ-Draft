// EZD-3022 AC-EZD-3022-1. Expected numbers are the 2.5D build spec's "Device mounting defaults (editable)" table:
// receptacle 16" AFF; switch, 3-way, dimmer 48"; dedicated receptacle 48"; wall sconce 66"; ice maker box 12". The
// ticket record maps the kinds to the keys; floor and ceiling kinds have no default.
import { describe, expect, it } from 'vitest';
import { defaultMountingHeight } from './mounting';

describe('EZD-3022 defaultMountingHeight', () => {
  it('AC-1: with nothing stored, each kind reads the spec table', () => {
    for (const defaults of [{}, null, undefined]) {
      expect(defaultMountingHeight('receptacle_duplex', defaults)).toBe(16);
      expect(defaultMountingHeight('receptacle_gfci', defaults)).toBe(16);
      expect(defaultMountingHeight('switch_single', defaults)).toBe(48);
      expect(defaultMountingHeight('switch_3way', defaults)).toBe(48);
      expect(defaultMountingHeight('switch_dimmer', defaults)).toBe(48);
      expect(defaultMountingHeight('receptacle_dedicated', defaults)).toBe(48);
      expect(defaultMountingHeight('receptacle_240v', defaults)).toBe(48);
      expect(defaultMountingHeight('wall_sconce', defaults)).toBe(66);
      expect(defaultMountingHeight('ice_maker_box', defaults)).toBe(12);
      expect(defaultMountingHeight('recessed_light', defaults)).toBeNull();
      expect(defaultMountingHeight('receptacle_floor', defaults)).toBeNull();
    }
  });

  it('each kind reads its own row', () => {
    const d = {
      mounting_receptacle: 18,
      mounting_switch: 44,
      mounting_dedicated_receptacle: 42,
      mounting_wall_sconce: 70,
      mounting_ice_maker_box: 14,
    };
    expect(defaultMountingHeight('receptacle_duplex', d)).toBe(18);
    expect(defaultMountingHeight('receptacle_gfci', d)).toBe(18);
    expect(defaultMountingHeight('switch_dimmer', d)).toBe(44);
    expect(defaultMountingHeight('receptacle_240v', d)).toBe(42);
    expect(defaultMountingHeight('wall_sconce', d)).toBe(70);
    expect(defaultMountingHeight('ice_maker_box', d)).toBe(14);
  });

  it('a row not set or not a positive number reads as the spec number', () => {
    expect(defaultMountingHeight('switch_single', { mounting_switch: null })).toBe(48);
    expect(defaultMountingHeight('switch_single', { mounting_switch: 0 })).toBe(48);
    expect(defaultMountingHeight('switch_single', { mounting_switch: '44' })).toBe(48);
  });

  it('ceiling, floor and the wall kinds the table does not list have no default', () => {
    for (const k of [
      'ceiling_fan',
      'pendant',
      'smoke_detector',
      'co_detector',
      'smoke_co_detector',
      'speaker',
      'camera',
      'wifi_ap',
      'data',
      'tv',
      'doorbell',
      'ev_charger',
      'disconnect',
    ] as const)
      expect(defaultMountingHeight(k, { mounting_switch: 44 }), k).toBeNull();
  });
});
