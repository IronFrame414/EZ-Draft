// EZD-1617 (S15e Validation "Markup must be a number of 0 or more"; catalog_category.markup_pct numeric(7, 2); S15e
// Decision 3; vault/build/assumptions/EZD-1617.md Settled "Edge profile library": Name, Thickness and Radius (lengths,
// Q-0561), "drawn as a simple section the way EZD-417's are" (20261122160000_edge_profile.sql: 60 by 40, slab from
// y 10 to 30, the edge on the right)). Expected values: a 5/8" radius on a 1 1/4" slab is half the 20-unit slab height,
// 10 units; a radius equal to the thickness rounds the whole edge, 20 units.
import { describe, expect, it } from 'vitest';
import { customSectionSvg, isCustomEdgeKey, parseEdgeProfileBody } from './edge-library';
import { parseCatalogSettingsBody, parseMarkup } from './settings';

describe('EZD-1617 markup', () => {
  it('a typed markup is a number of 0 or more with at most two decimals; empty is none', () => {
    expect(parseMarkup('30')).toBe(30);
    expect(parseMarkup(' 22.5 % ')).toBe(22.5);
    expect(parseMarkup('0')).toBe(0);
    expect(parseMarkup('')).toBeNull();
    expect(parseMarkup('-1')).toBe('invalid');
    expect(parseMarkup('abc')).toBe('invalid');
    expect(parseMarkup('1.234')).toBe('invalid');
    expect(parseMarkup('100000')).toBe('invalid');
  });

  it('the PUT body keeps a row markup only when it is sent; a bad one is refused', () => {
    expect(
      parseCatalogSettingsBody({
        categories: [
          { key: 'tile', name: null, allowance: null, markup: 30 },
          { key: 'cabinets', name: null, allowance: null },
          { key: 'paint', name: null, allowance: null, markup: null },
        ],
      }),
    ).toEqual({
      ok: true,
      body: {
        categories: [
          { key: 'tile', name: null, allowance: null, markup: 30 },
          { key: 'cabinets', name: null, allowance: null },
          { key: 'paint', name: null, allowance: null, markup: null },
        ],
      },
    });
    for (const markup of [-1, '30', 1.234, 100000, Number.NaN]) {
      expect(parseCatalogSettingsBody({ categories: [{ key: 'tile', name: null, allowance: null, markup }] })).toEqual(
        { ok: false, code: 'invalid_input' },
      );
    }
    expect(
      parseCatalogSettingsBody({ categories: [{ key: 'tile', name: null, allowance: null, markup: 22.55 }] }).ok,
    ).toBe(true);
  });
});

describe('EZD-1617 edge profiles', () => {
  it('custom keys are the seeded Custom row and added ones; the six others are standard', () => {
    expect(isCustomEdgeKey('custom')).toBe(true);
    expect(isCustomEdgeKey('custom_0123456789ab')).toBe(true);
    for (const k of ['eased', 'bevel', 'half_bullnose', 'full_bullnose', 'ogee', 'mitered_apron']) {
      expect(isCustomEdgeKey(k)).toBe(false);
    }
  });

  it('the simple section rounds the top corner in proportion to the thickness', () => {
    expect(customSectionSvg(1.25, 0.625)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M0 10 H50 A10 10 0 0 1 60 20 V30 H0 Z" fill="#e8e4dc" stroke="#33363d" stroke-width="1.5"/></svg>',
    );
    expect(customSectionSvg(1.25, 1.25)).toContain('d="M0 10 H40 A20 20 0 0 1 60 30 V30 H0 Z"');
    expect(customSectionSvg(1.25, 0)).toContain('d="M0 10 H60 V30 H0 Z"');
  });

  it('add needs name, thickness and radius; change takes any of them and a drawing', () => {
    expect(parseEdgeProfileBody({ name: ' Waterfall ', thickness: 1.25, radius: 0.625 }, 'add')).toEqual({
      name: 'Waterfall',
      thickness: 1.25,
      radius: 0.625,
    });
    expect(parseEdgeProfileBody({ name: 'W', thickness: 1.25 }, 'add')).toBeNull();
    expect(parseEdgeProfileBody({ name: 'W', thickness: 0, radius: 0 }, 'add')).toBeNull();
    expect(parseEdgeProfileBody({ name: 'W', thickness: 13, radius: 0 }, 'add')).toBeNull();
    expect(parseEdgeProfileBody({ name: 'W', thickness: 1, radius: -1 }, 'add')).toBeNull();
    expect(parseEdgeProfileBody({ name: 'W', thickness: 1, radius: 0, sectionSvg: '<svg/>' }, 'add')).toBeNull();
    expect(parseEdgeProfileBody({ sectionSvg: '<svg/>' }, 'change')).toEqual({ sectionSvg: '<svg/>' });
    expect(parseEdgeProfileBody({}, 'change')).toBeNull();
    expect(parseEdgeProfileBody({ name: '' }, 'change')).toBeNull();
    expect(parseEdgeProfileBody({ other: 1 }, 'change')).toBeNull();
  });
});
