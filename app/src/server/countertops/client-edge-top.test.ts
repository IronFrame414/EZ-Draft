// EZD-1209 (S18b Layout "material line", "cross-section card", "Mini plan"; S18b Controls "Cross-section drawing ...
// dims 1 1/2" (overhang) and 3 cm (thickness)", "Mini plan ... 'about 33 linear ft' | Exposed edges only"; R24 #33;
// vault/build/assumptions/EZD-1209.md Settled "Edge price total and LF numbers", "Cross-section, material line and mini
// plan"). Hand numbers for a 154" × 25 1/2" top against the wall on its back side: exposed edges right 25.5 + front
// 154 + left 25.5 = 205" = 17.083 LF → "about 17"; thickness 1.1811" × 2.54 = 3.0 cm → "3"; front overhang 1.5 →
// "1 1/2". Mini plan (plan y up, so y = 0 draws at the bottom): scale (64 − 2·3) / 154 = 0.376623; 154 → 58 + 3 = 61;
// 25.5 → 9.604 + 3 = 12.6; box 64 × 16.
// Price: $25/LF × 205/12 LF = $427.0833 → $427.08 (EZD-417 rounding, half up to the cent).
import { edgeOfferTotal, type CountertopPieceData } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { clientEdgeTop, miniPlan, sectionOverhang } from './client-edge-top';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const edge = (kind: 'wall' | 'exposed' | 'seating' | 'flush', overhang: number) => ({
  kind,
  overhang,
  backsplashHeight: kind === 'wall' ? 4 : null,
  profileId: null,
});

const TOP: CountertopPieceData = {
  geometry: {
    outline: [
      { x: 0, y: 0 },
      { x: 154, y: 0 },
      { x: 154, y: 25.5 },
      { x: 0, y: 25.5 },
    ],
  },
  status: 'new',
  level: LEVEL,
  attributes: {
    label: 'A',
    name: 'Sink wall',
    materialItemId: null,
    thickness: 1.1811,
    edges: [edge('wall', 0), edge('exposed', 1.5), edge('exposed', 1.5), edge('exposed', 1.5)],
  },
};

describe('EZD-1209 the client edge step top', () => {
  it('material line parts, overhang, exposed LF and mini plan from the sent piece', () => {
    expect(clientEdgeTop(TOP, 'Quartz')).toEqual({
      materialName: 'Quartz',
      thicknessCm: '3',
      overhang: '1 1/2',
      exposedLf: 17,
      plan: {
        width: 64,
        height: 16,
        outline: 'M3 12.6 L61 12.6 L61 3 L3 3 Z',
        exposed: 'M61 12.6 L61 3 M61 3 L3 3 M3 3 L3 12.6',
      },
    });
  });

  it('a blank material name reads as none', () => {
    expect(clientEdgeTop(TOP, '  ')?.materialName).toBeNull();
    expect(clientEdgeTop(TOP, null)?.materialName).toBeNull();
  });

  it('an object that is not a countertop piece gives no top', () => {
    expect(clientEdgeTop({ geometry: {} }, 'Quartz')).toBeNull();
    expect(clientEdgeTop(null, null)).toBeNull();
  });

  it('the section overhang is the plain exposed edges’ own, not a seating side', () => {
    const island: CountertopPieceData = {
      ...TOP,
      attributes: {
        ...TOP.attributes,
        edges: [edge('exposed', 1.5), edge('exposed', 1.5), edge('seating', 12), edge('exposed', 1.5)],
      },
    };
    expect(sectionOverhang(island)).toBe(1.5);
    // Only a seating side: its overhang.
    const seatingOnly: CountertopPieceData = {
      ...TOP,
      attributes: { ...TOP.attributes, edges: [edge('wall', 0), edge('wall', 0), edge('seating', 10), edge('wall', 0)] },
    };
    expect(sectionOverhang(seatingOnly)).toBe(10);
  });

  it('a top taller than wide scales on its height', () => {
    const tall: CountertopPieceData = {
      ...TOP,
      geometry: {
        outline: [
          { x: 0, y: 0 },
          { x: 29, y: 0 },
          { x: 29, y: 116 },
          { x: 0, y: 116 },
        ],
      },
    };
    // (64 − 6) / 116 = 0.5: 29 → 14.5 + 3 = 17.5, box ceil(14.5 + 6) = 21 × 64.
    expect(miniPlan(tall)).toMatchObject({ width: 21, height: 64, outline: 'M3 61 L17.5 61 L17.5 3 L3 3 Z' });
  });

  it('the frozen edge total for $25/LF on this top is $427.08 (EZD-417 function)', () => {
    expect(edgeOfferTotal(25, TOP)).toBe(427.08);
  });
});
