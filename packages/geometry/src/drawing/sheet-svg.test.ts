// EZD-702b: sheetSvg, a drawing list on a sheet (09h Sheet set rules: 1/4" = 1'-0" plans; text prints at a fixed
// paper size at any scale; line weights by role: cut heavy, beyond light, hidden dashed, dims thinnest).
import { describe, expect, it } from 'vitest';
import { QUARTER_INCH_SCALE, SHEET_PEN_IN, escapeXml, sheetSvg, type DrawingList } from '../index';

const AREA = { x: 0, y: 0, width: 10, height: 10 };
const list = (items: DrawingList['items']): DrawingList => ({ level: 'L', items, omitted: [] });
const attr = (markup: string, name: string): string[] =>
  [...markup.matchAll(new RegExp(` ${name}="([^"]*)"`, 'g'))].map((m) => m[1]!);

describe('EZD-702b sheetSvg', () => {
  it('1/4" = 1\'-0" is 1/48 paper inch per model inch', () => {
    expect(QUARTER_INCH_SCALE * 48).toBeCloseTo(1, 12);
    const svg = sheetSvg(
      list([{ kind: 'line', layer: 'existing', objectId: 'A', role: 'cut', from: { x: 0, y: 0 }, to: { x: 96, y: 0 } }]),
      { scale: QUARTER_INCH_SCALE, area: AREA },
    );
    // An 8'-0" line is 2" on paper, centred in the area.
    const [x1, x2] = [Number(attr(svg.markup, 'x1')[0]), Number(attr(svg.markup, 'x2')[0])];
    expect(x2 - x1).toBeCloseTo(2, 6);
    expect((x1 + x2) / 2).toBeCloseTo(5, 6);
    expect(Number(attr(svg.markup, 'y1')[0])).toBeCloseTo(5, 6);
    expect(svg.shown).toEqual(['A']);
  });

  it('line weights by role: cut heavier than beyond, hidden dashed, dimensions thinnest', () => {
    expect(SHEET_PEN_IN.cut).toBeGreaterThan(SHEET_PEN_IN.beyond);
    expect(SHEET_PEN_IN.dimension).toBeLessThan(SHEET_PEN_IN.beyond);
    expect(SHEET_PEN_IN.dimension).toBeLessThan(SHEET_PEN_IN.hidden);
    const roles = ['cut', 'beyond', 'hidden', 'center', 'dimension'] as const;
    const svg = sheetSvg(
      list(
        roles.map((role, i) => ({
          kind: 'line' as const,
          layer: 'existing' as const,
          objectId: role,
          role,
          from: { x: 0, y: i },
          to: { x: 10, y: i },
        })),
      ),
      { scale: 1, area: AREA },
    );
    const lines = svg.markup.split('/>').filter((s) => s.includes('<line'));
    expect(lines).toHaveLength(5);
    lines.forEach((l, i) => {
      expect(l).toContain(`data-role="${roles[i]}"`);
      expect(l.includes('stroke-dasharray')).toBe(roles[i] === 'hidden' || roles[i] === 'center');
    });
  });

  it('text prints at its point size at any scale', () => {
    const text = {
      kind: 'text' as const,
      layer: 'dimensions' as const,
      objectId: 'M',
      text: `12'-0"`,
      font: 'dm-mono-400' as const,
      sizePt: 9,
      widthPt: 30,
      at: { x: 0, y: 0 },
      rotationDeg: 90,
      align: 'center' as const,
    };
    for (const scale of [QUARTER_INCH_SCALE, 0.5 / 12]) {
      const svg = sheetSvg(list([text]), { scale, area: AREA });
      expect(Number(attr(svg.markup, 'font-size')[0])).toBeCloseTo(9 / 72, 6);
      expect(svg.markup).toContain('rotate(-90 5 5)');
    }
  });

  it('escapes typed text so a room name cannot add markup', () => {
    expect(escapeXml(`<a href='x'>&"`)).toBe('&lt;a href=&#39;x&#39;&gt;&amp;&quot;');
    const svg = sheetSvg(
      list([
        {
          kind: 'text',
          layer: 'rooms',
          objectId: 'R"><script>',
          text: '<script>alert(1)</script> & co',
          font: 'instrument-sans-600',
          sizePt: 9,
          letterSpacingPt: 0.9,
          widthPt: 50,
          at: { x: 0, y: 0 },
          rotationDeg: 0,
          align: 'center',
        },
      ]),
      { scale: 1, area: AREA },
    );
    expect(svg.markup).not.toContain('<script>');
    expect(svg.markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; co');
    expect(svg.markup).toContain('data-object-id="R&quot;&gt;&lt;script&gt;"');
  });

  it('an arc is drawn counter-clockwise in the model, so clockwise on paper (y flipped)', () => {
    const svg = sheetSvg(
      list([
        {
          kind: 'arc',
          layer: 'new',
          objectId: 'D',
          role: 'hidden',
          center: { x: 0, y: 0 },
          radius: 36,
          startAngle: 0,
          endAngle: 90,
        },
      ]),
      { scale: QUARTER_INCH_SCALE, area: AREA },
    );
    // Bounds are the circle's box, so the centre maps to (5, 5); radius 36/48 = 0.75.
    expect(attr(svg.markup, 'd')[0]).toBe('M 5.75 5 A 0.75 0.75 0 0 0 5 4.25');
  });

  it('an empty list draws nothing', () => {
    expect(sheetSvg(list([]), { scale: 1, area: AREA })).toEqual({ markup: '', shown: [] });
  });
});

// EZD-703 (A2.0 Demo, phase-07 EZD-703 "Existing, Demo and Proposed views driven by object status"): what is removed is
// dashed with no poché; what stays keeps its solid line and poché.
describe('EZD-703 sheetSvg demo items', () => {
  it('draws demo lines dashed and leaves out demo poché', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
    ];
    const svg = sheetSvg(
      list([
        { kind: 'fill', layer: 'existing', objectId: 'E', points: square },
        { kind: 'line', layer: 'existing', objectId: 'E', role: 'cut', from: { x: 0, y: 0 }, to: { x: 4, y: 0 } },
        { kind: 'fill', layer: 'demo', objectId: 'D', points: square },
        { kind: 'line', layer: 'demo', objectId: 'D', role: 'cut', from: { x: 0, y: 4 }, to: { x: 4, y: 4 } },
      ]),
      { scale: 1, area: AREA },
    );
    const parts = svg.markup.split('/>');
    const of = (id: string, tag: string) => parts.filter((p) => p.includes(`<${tag}`) && p.includes(`data-object-id="${id}"`));
    expect(of('E', 'polygon')).toHaveLength(1);
    expect(of('E', 'line')[0]).not.toContain('stroke-dasharray');
    expect(of('D', 'polygon')).toHaveLength(0);
    expect(of('D', 'line')[0]).toContain('stroke-dasharray');
    expect(svg.shown).toEqual(['D', 'E']);
  });
});

// EZD-705 (vault/build/assumptions/EZD-705.md settled "Line weights by role": cut 0.50 mm, beyond 0.18 mm, hidden
// 0.25 mm dashed, dimensions and leaders 0.13 mm; 09h "minimum 3/32\" on 24×36").
describe('EZD-705 sheetSvg print rules', () => {
  it('pens are the settled widths at every scale', () => {
    expect(SHEET_PEN_IN.cut * 25.4).toBeCloseTo(0.5, 9);
    expect(SHEET_PEN_IN.beyond * 25.4).toBeCloseTo(0.18, 9);
    expect(SHEET_PEN_IN.hidden * 25.4).toBeCloseTo(0.25, 9);
    expect(SHEET_PEN_IN.dimension * 25.4).toBeCloseTo(0.13, 9);
    for (const scale of [QUARTER_INCH_SCALE, 0.5 / 12]) {
      const svg = sheetSvg(
        list([{ kind: 'line', layer: 'existing', objectId: 'A', role: 'cut', from: { x: 0, y: 0 }, to: { x: 96, y: 0 } }]),
        { scale, area: AREA },
      );
      expect(Number(attr(svg.markup, 'stroke-width')[0])).toBeCloseTo(0.5 / 25.4, 5);
    }
  });

  it('no text prints smaller than 3/32"', () => {
    const svg = sheetSvg(
      list([
        {
          kind: 'text',
          layer: 'rooms',
          objectId: 'T',
          text: 'tiny',
          font: 'dm-mono-400',
          sizePt: 4,
          widthPt: 10,
          at: { x: 0, y: 0 },
          rotationDeg: 0,
          align: 'center',
        },
      ]),
      { scale: QUARTER_INCH_SCALE, area: AREA },
    );
    expect(Number(attr(svg.markup, 'font-size')[0])).toBeCloseTo(3 / 32, 6);
  });
});

// EZD-804 (AC-EZD-804-2 "Hidden lines print dashed."; vault/build/assumptions/EZD-804.md Settled "Pen widths" and
// "Dash patterns on paper": Hidden 0.25 mm, 3/32" dash and 1/16" gap; Center 0.18 mm, 1/2" long, 1/8" gap, 1/16"
// short, 1/8" gap; Cut 0.50 mm and Beyond 0.18 mm solid). Paper inches: 3/32 = 0.09375, 1/16 = 0.0625.
describe('EZD-804 line roles on paper', () => {
  const line = (role: 'cut' | 'beyond' | 'hidden' | 'center') => ({
    kind: 'line' as const,
    layer: 'new' as const,
    objectId: role,
    role,
    from: { x: 0, y: 0 },
    to: { x: 48, y: 0 },
  });
  const one = (role: 'cut' | 'beyond' | 'hidden' | 'center') =>
    sheetSvg(list([line(role)]), { scale: 1 / 8, area: AREA }).markup;

  it('pen widths: Cut 0.50, Beyond 0.18, Hidden 0.25, Center 0.18 mm', () => {
    expect(SHEET_PEN_IN.cut * 25.4).toBeCloseTo(0.5, 12);
    expect(SHEET_PEN_IN.beyond * 25.4).toBeCloseTo(0.18, 12);
    expect(SHEET_PEN_IN.hidden * 25.4).toBeCloseTo(0.25, 12);
    expect(SHEET_PEN_IN.center * 25.4).toBeCloseTo(0.18, 12);
    expect(Number(attr(one('center'), 'stroke-width')[0])).toBeCloseTo(0.18 / 25.4, 5);
  });

  it('a Hidden line prints dashed 3/32" on, 1/16" off, at any scale', () => {
    expect(attr(one('hidden'), 'stroke-dasharray')).toEqual(['0.09375 0.0625']);
    const big = sheetSvg(list([line('hidden')]), { scale: 1, area: AREA }).markup;
    expect(attr(big, 'stroke-dasharray')).toEqual(['0.09375 0.0625']);
  });

  it('a Center line prints long and short dashes: 1/2", 1/8" gap, 1/16", 1/8" gap', () => {
    expect(attr(one('center'), 'stroke-dasharray')).toEqual(['0.5 0.125 0.0625 0.125']);
  });

  it('Cut and Beyond lines print solid', () => {
    expect(one('cut')).not.toContain('stroke-dasharray');
    expect(one('beyond')).not.toContain('stroke-dasharray');
  });
});

// EZD-1119 (Settled "The drawing list has no image item": the image item is a storage path and a box): a sheet image
// is an <image> at its box, fitted keeping its proportions, its link escaped.
describe('EZD-1119 sheetImageSvg', () => {
  it('places the image at its box in paper inches, fitted and centred', async () => {
    const { sheetImageSvg } = await import('../index');
    const out = sheetImageSvg(
      { id: 'r1', path: 't/p/r1/1600.jpg', box: { x: 1.5, y: 2, width: 4, height: 3 } },
      'https://s.example/r1.jpg?token=a&b=c',
    );
    expect(out.startsWith('<image ')).toBe(true);
    expect(attr(out, 'x')).toEqual(['1.5']);
    expect(attr(out, 'y')).toEqual(['2']);
    expect(attr(out, 'width')).toEqual(['4']);
    expect(attr(out, 'height')).toEqual(['3']);
    expect(attr(out, 'preserveAspectRatio')).toEqual(['xMidYMid meet']);
    expect(attr(out, 'href')).toEqual(['https://s.example/r1.jpg?token=a&amp;b=c']);
    expect(attr(out, 'data-image-id')).toEqual(['r1']);
  });
});
