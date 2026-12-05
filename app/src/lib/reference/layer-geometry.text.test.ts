// EZD-912 (Q-0786; vault/build/assumptions/EZD-912.md Settled "The gray copy": "Text and hatches are kept as lines and
// text"): the reference worker reads each line of text back from the buffer's glyph pens. The pens here are laid as
// the converter lays them (reference-dxf/convert.ts `text`): one per character along the baseline, DM Mono's advance
// 0.6 em each, none for a space.
import { describe, expect, it } from 'vitest';
import { referenceTexts } from './layer-geometry';

// Pens for `value` from (x, y) at `em`, turned `rot`.
function pens(value: string, x: number, y: number, em: number, rot = 0): number[] {
  const out: number[] = [];
  [...value].forEach((ch, i) => {
    if (ch === ' ') return;
    const along = i * 0.6 * em;
    out.push(x + Math.cos(rot) * along, y + Math.sin(rot) * along, em, rot, ch.codePointAt(0)!);
  });
  return out;
}

describe('EZD-912 reference text from glyph pens', () => {
  it('reads one line with its spaces, its pen, size, turn and width', () => {
    const glyphs = Float32Array.from(pens('SEE NOTE 3', 70, 124, 4));
    const got = referenceTexts({ glyphs }, [[0, glyphs.length / 5]]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ x: 70, y: 124, em: 4, rot: 0, text: 'SEE NOTE 3' });
    // Ten characters at 0.6 × 4".
    expect(got[0]!.width).toBeCloseTo(24, 4);
  });

  it('splits an entity into its lines (an MTEXT), and keeps entities apart', () => {
    const a = [...pens('MASTER', 20, 100, 4), ...pens('SUITE', 20, 93, 4)];
    const b = pens('BATH', 52.8, 150, 6);
    const glyphs = Float32Array.from([...a, ...b]);
    const got = referenceTexts({ glyphs }, [
      [0, a.length / 5],
      [a.length / 5, b.length / 5],
    ]);
    expect(got.map((t) => t.text)).toEqual(['MASTER', 'SUITE', 'BATH']);
    expect(got[1]).toMatchObject({ x: 20, y: 93 });
    expect(got[2]!.width).toBeCloseTo(4 * 0.6 * 6, 4);
  });

  it('reads turned text along its own baseline', () => {
    const glyphs = Float32Array.from(pens("15'-0\"", -28, 90, 4, Math.PI / 2));
    const got = referenceTexts({ glyphs }, [[0, glyphs.length / 5]]);
    expect(got.map((t) => t.text)).toEqual(["15'-0\""]);
    expect(got[0]!.rot).toBeCloseTo(Math.PI / 2, 6);
  });
});
