// EZD-620 AC-EZD-620-1: a project in Palm Beach County reports climate zone 1 and no HVHZ flag. Expected values from
// vault/build/assumptions/EZD-620.md Settled row 1: climate zone 1 is Broward, Collier, Hendry, Lee, Miami-Dade,
// Monroe and Palm Beach, zone 2 every other county (catalog RC-066 note, FBC-EC Table R301.1); HVHZ is Miami-Dade and
// Broward (R3-003 needs "HVHZ (Miami-Dade/Broward)"; RC-001 note "Palm Beach County is not HVHZ"). The county is one
// of Florida's 67 counties.
import { describe, expect, it } from 'vitest';
import {
  FLORIDA_COUNTIES,
  climateZoneOf,
  codeProjectValues,
  isFloridaCounty,
  isHvhzCounty,
} from './index';

describe('EZD-620 AC-EZD-620-1: county → climate zone and HVHZ', () => {
  it('Palm Beach is climate zone 1 and not HVHZ', () => {
    expect(climateZoneOf('Palm Beach')).toBe(1);
    expect(isHvhzCounty('Palm Beach')).toBe(false);
  });

  it('Miami-Dade and Broward are zone 1 and HVHZ', () => {
    for (const c of ['Miami-Dade', 'Broward']) {
      expect(climateZoneOf(c)).toBe(1);
      expect(isHvhzCounty(c)).toBe(true);
    }
  });

  it('the seven zone 1 counties, and zone 2 for every other', () => {
    const zone1 = ['Broward', 'Collier', 'Hendry', 'Lee', 'Miami-Dade', 'Monroe', 'Palm Beach'];
    for (const c of FLORIDA_COUNTIES) {
      expect(climateZoneOf(c), c).toBe(zone1.includes(c) ? 1 : 2);
      expect(isHvhzCounty(c), c).toBe(c === 'Miami-Dade' || c === 'Broward');
    }
    expect(climateZoneOf('Duval')).toBe(2);
    expect(climateZoneOf('Monroe')).toBe(1);
  });

  it('lists Florida’s 67 counties once each', () => {
    expect(FLORIDA_COUNTIES).toHaveLength(67);
    expect(new Set(FLORIDA_COUNTIES).size).toBe(67);
  });

  it('no county, or a name that is not a Florida county, is not known: never a guessed zone 2', () => {
    for (const c of [null, undefined, '', 'Cook', 'palm beach']) {
      expect(climateZoneOf(c)).toBeNull();
      expect(isHvhzCounty(c)).toBeNull();
      expect(isFloridaCounty(c)).toBe(false);
    }
  });
});

describe('EZD-620 codeProjectValues: what the rules read', () => {
  it('adds the climate zone, HVHZ and alteration level; drops cleared values', () => {
    const v = codeProjectValues({ county: 'Palm Beach', flood_zone: null, year_built: 1972 }, { objects: [] });
    expect(v).toEqual({ county: 'Palm Beach', year_built: 1972, climate_zone: 1, hvhz: false, alteration_level: 1 });
  });

  it('no county: no climate zone and no HVHZ flag', () => {
    expect(codeProjectValues({}, { objects: [] })).toEqual({ alteration_level: 1 });
  });
});
