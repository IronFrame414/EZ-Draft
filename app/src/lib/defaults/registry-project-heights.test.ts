// EZD-3003 (AC-EZD-3003-1; 2.5D build spec "Project and levels" and Geometry rules "Device mounting defaults
// (editable)"): the wall height, the island base height and the six mounting heights are per-project lengths. The
// expected numbers are the spec's: wall 96, island base 34 1/2, receptacle 16, over counter 6 (above the counter top),
// switch 48, dedicated receptacle 48, wall sconce 66, ice maker box 12.
import { describe, expect, it } from 'vitest';
import { PER_PROJECT_KEYS, STORABLE_KEYS, defaultRow } from './registry';
import { checkValue, effectiveDefaults, projectDefaultsCopy } from './values';

const SPEC: Record<string, number> = {
  wall_height: 96,
  island_base_height: 34.5,
  mounting_receptacle: 16,
  mounting_receptacle_over_counter: 6,
  mounting_switch: 48,
  mounting_dedicated_receptacle: 48,
  mounting_wall_sconce: 66,
  mounting_ice_maker_box: 12,
};
const KEYS = Object.keys(SPEC);

describe('EZD-3003 project heights', () => {
  it('with nothing stored the effective values are the spec defaults', () => {
    const eff = effectiveDefaults({}, null);
    for (const k of KEYS) expect(eff[k], k).toBe(SPEC[k]);
    const none = effectiveDefaults(null, undefined);
    for (const k of KEYS) expect(none[k], k).toBe(SPEC[k]);
  });

  it('are per-project, storable, positive inch lengths', () => {
    for (const k of KEYS) {
      expect(defaultRow(k), k).toMatchObject({ type: 'length', unit: 'in', perProject: true });
      expect(PER_PROJECT_KEYS, k).toContain(k);
      expect(STORABLE_KEYS, k).toContain(k);
      const row = defaultRow(k)!;
      expect(checkValue(row, 0).ok, k).toBe(false);
      expect(checkValue(row, -1).ok, k).toBe(false);
      expect(checkValue(row, 42.5).ok, k).toBe(true);
    }
    expect(defaultRow('mounting_receptacle_over_counter')?.hint).toBe(
      'office.defaults.hint.mounting_receptacle_over_counter',
    );
  });

  it('a company value wins over the default, and the project value wins over the company value', () => {
    const company = Object.fromEntries(KEYS.map((k) => [k, SPEC[k] + 1]));
    const project = Object.fromEntries(KEYS.map((k) => [k, SPEC[k] + 2]));
    const companyOnly = effectiveDefaults(company, {});
    const both = effectiveDefaults(company, project);
    for (const k of KEYS) {
      expect(companyOnly[k], k).toBe(SPEC[k] + 1);
      expect(both[k], k).toBe(SPEC[k] + 2);
    }
    // A wall height of 108 kept on the project, the company at 96.
    expect(effectiveDefaults({ wall_height: 96 }, { wall_height: 108 }).wall_height).toBe(108);
  });

  it('a project value that fails the check reads the company value', () => {
    expect(
      effectiveDefaults({ mounting_switch: 44 }, { mounting_switch: -3 }).mounting_switch,
    ).toBe(44);
  });

  it('projectDefaultsCopy includes every one of them', () => {
    const copy = projectDefaultsCopy({});
    for (const k of KEYS) expect(copy[k], k).toBe(SPEC[k]);
    expect(projectDefaultsCopy({ wall_height: 108, mounting_wall_sconce: 72 })).toMatchObject({
      wall_height: 108,
      mounting_wall_sconce: 72,
    });
  });
});
