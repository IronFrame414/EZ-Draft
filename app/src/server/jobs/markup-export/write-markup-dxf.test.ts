// EZD-911 (AC-EZD-911-1 "The DXF export holds the markup on layer Z-MARKUP-WP only"; vault/build/assumptions/EZD-911.md
// Settled "DXF"): the markup DXF read back with the app's one parser (reference-dxf parseReferenceDxf, dxf-parser with
// the HATCH handler).
//
// Fixture: a reference drawn in feet ($INSUNITS 2, 12 inches per unit) with one markup of each kind. Expected values are
// worked by hand from the sizes the writer states (paper inches at 1/4" = 1'-0", 48 model inches per paper inch):
// - Scallops 3/8" across on paper (EZD-232) are 18" = 1.5 ft: the 3 ft sides take 2 scallops and the 2 ft sides
//   round(2 / 1.5) = 1, so 6 ARCs. The first runs from (0, 0) to (1.5, 0) on the counter-clockwise outline: centre
//   (0.75, 0), radius 0.75, from 180° round to 360° (0°), bulging below the side (outside).
// - Text 1/8" on paper is 6" = 0.5 ft high; the comment pin's radius 3/32" is 4.5" = 0.375 ft.
// - The dim's stored length 10.5 ft is 126", printed at the plan's 1/2" precision as 10' 6" (03g display format, as row 7's 12' 6").
import { describe, expect, it } from 'vitest';
import { parseReferenceDxf } from '../reference-dxf/convert';
import { MARKUP_LAYER, writeMarkupDxf, type ExportMarkup } from './write-markup-dxf';

type E = {
  type: string;
  layer?: string;
  center?: { x: number; y: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  vertices?: { x: number; y: number }[];
  text?: string;
  startPoint?: { x: number; y: number };
  textHeight?: number;
};

const markups: ExportMarkup[] = [
  { kind: 'cloud', geometry: { a: { x: 0, y: 0 }, b: { x: 3, y: 2 } }, text: null, number: null, authorName: null },
  { kind: 'arrow', geometry: { from: { x: 5, y: 5 }, to: { x: 8, y: 5 } }, text: null, number: null, authorName: null },
  { kind: 'text', geometry: { at: { x: 1, y: 1 } }, text: 'Check', number: null, authorName: 'Josh Bishop' },
  {
    kind: 'dim',
    geometry: { from: { x: 0, y: 0 }, to: { x: 10.5, y: 0 }, length: 10.5 },
    text: null,
    number: null,
    authorName: null,
  },
  { kind: 'comment', geometry: { at: { x: 4, y: 4 } }, text: 'Hold 42 aisle', number: 1, authorName: 'Josh Bishop' },
];

const parse = (text: string) => {
  const parsed = parseReferenceDxf(text);
  return { header: parsed.header ?? {}, entities: (parsed.entities ?? []) as unknown as E[] };
};

describe('EZD-911 markup DXF', () => {
  it('AC-EZD-911-1 every entity is on layer Z-MARKUP-WP, in the reference file units', () => {
    const { header, entities } = parse(writeMarkupDxf({ insUnits: 2, inchesPerUnit: 12, markups }));
    expect(header['$INSUNITS']).toBe(2);
    expect(entities.length).toBeGreaterThan(0);
    expect(new Set(entities.map((e) => e.layer))).toEqual(new Set([MARKUP_LAYER]));
    const count = (type: string) => entities.filter((e) => e.type === type).length;
    // Cloud 6 ARCs; arrow LINE + HATCH head; text TEXT; dim LINE + 2 ticks + TEXT; comment CIRCLE + 2 TEXTs.
    expect(count('ARC')).toBe(6);
    expect(count('LINE')).toBe(4);
    expect(count('HATCH')).toBe(1);
    expect(count('CIRCLE')).toBe(1);
    expect(count('TEXT')).toBe(4);
    expect(entities.length).toBe(16);
  });

  it('writes the markup where it is stored, so it overlays the architect drawing', () => {
    const { entities } = parse(writeMarkupDxf({ insUnits: 2, inchesPerUnit: 12, markups }));
    const arc = entities.find((e) => e.type === 'ARC')!;
    expect(arc.center!.x).toBeCloseTo(0.75, 9);
    expect(arc.center!.y).toBeCloseTo(0, 9);
    expect(arc.radius).toBeCloseTo(0.75, 9);
    // dxf-parser reads ARC angles in radians: 180° is π, 0° is 0.
    expect(arc.startAngle).toBeCloseTo(Math.PI, 6);
    expect(arc.endAngle).toBeCloseTo(0, 6);

    const shaft = entities.find((e) => e.type === 'LINE')!;
    expect(shaft.vertices!.map((p) => [p.x, p.y])).toEqual([
      [5, 5],
      [8, 5],
    ]);

    const texts = entities.filter((e) => e.type === 'TEXT').map((e) => e.text);
    expect(texts).toEqual(['Check', `10' 6"`, '1', 'Josh Bishop: Hold 42 aisle']);
    const check = entities.find((e) => e.type === 'TEXT' && e.text === 'Check')!;
    expect(check.startPoint).toMatchObject({ x: 1, y: 1 });
    expect(check.textHeight).toBeCloseTo(0.5, 9);

    const pin = entities.find((e) => e.type === 'CIRCLE')!;
    expect(pin.center).toMatchObject({ x: 4, y: 4 });
    expect(pin.radius).toBeCloseTo(0.375, 9);
  });

  it('writes $INSUNITS as the reference has it (millimetres)', () => {
    const { header, entities } = parse(
      writeMarkupDxf({ insUnits: 4, inchesPerUnit: 1 / 25.4, markups: [markups[2]!] }),
    );
    expect(header['$INSUNITS']).toBe(4);
    // 6" of text is 152.4 mm.
    expect(entities[0]!.textHeight).toBeCloseTo(152.4, 6);
  });

  it('holds only the markup layer with no markup', () => {
    const { entities } = parse(writeMarkupDxf({ insUnits: 1, inchesPerUnit: 1, markups: [] }));
    expect(entities).toEqual([]);
  });
});
