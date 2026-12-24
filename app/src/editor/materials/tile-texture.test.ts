// EZD-3128 (ticket "A lazy browser helper paints that unit from the one image with grout-colored joints into a texture
// for EZD-3133"; spec "Pattern built from the single image at true scale"). A recording 2D context stands in for the
// browser's canvas. Expected sizes come from the ticket's 12 in. x 24 in. tile with 1/8 in. grout (AC-EZD-3128-1) at
// 16 pixels to the inch.
import { tilePatternUnit, type TileUnit } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { paintTileUnit, type TilePaintContext } from './tile-texture';

type Call = { op: string; args: unknown[]; fill?: unknown };

function recorder() {
  const calls: Call[] = [];
  const ctx: TilePaintContext = {
    fillStyle: '',
    fillRect: (...args) => calls.push({ op: 'fillRect', args, fill: ctx.fillStyle }),
    save: () => calls.push({ op: 'save', args: [] }),
    restore: () => calls.push({ op: 'restore', args: [] }),
    translate: (...args) => calls.push({ op: 'translate', args }),
    rotate: (...args) => calls.push({ op: 'rotate', args }),
    drawImage: (...args) => calls.push({ op: 'drawImage', args }),
  };
  const made: { width: number; height: number }[] = [];
  const make = (width: number, height: number) => {
    const c = { width, height, getContext: () => ctx };
    made.push(c);
    return c;
  };
  return { calls, make, made };
}

const IMAGE = { tag: 'one tile image' } as unknown as CanvasImageSource;
const unit = (pattern: 'stack' | 'offset' | 'herringbone' | 'diagonal'): TileUnit =>
  tilePatternUnit({ pattern, width: 12, length: 24, grout: 0.125 })!;

describe('EZD-3128 tile texture painter', () => {
  it('stack: the unit at true scale, grout first, then the one image drawn at the tile size', () => {
    const r = recorder();
    const t = paintTileUnit(unit('stack'), IMAGE, '#c8c8c8', r.make, 16);
    expect(t).not.toBeNull();
    // 24 1/8 x 12 1/8 in. at 16 px/in.
    expect(r.made).toEqual([expect.objectContaining({ width: 386, height: 194 })]);
    expect(t).toMatchObject({ widthInches: 24.125, heightInches: 12.125, rotation: 0 });
    expect(r.calls[0]).toEqual({ op: 'fillRect', args: [0, 0, 386, 194], fill: '#c8c8c8' });
    const draws = r.calls.filter((c) => c.op === 'drawImage');
    expect(draws.length).toBeGreaterThanOrEqual(1);
    for (const d of draws) expect(d.args).toEqual([IMAGE, -192, -96, 384, 192]);
    // The tile centered 12 in. and 6 in. from the lower-left: 192 px across, 194 - 96 px down.
    const moves = r.calls.filter((c) => c.op === 'translate').map((c) => c.args);
    expect(moves).toContainEqual([192, 98]);
  });

  it('offset: the second row is drawn shifted half of (length + grout) and wraps around the unit edge', () => {
    const r = recorder();
    paintTileUnit(unit('offset'), IMAGE, '#000000', r.make, 16);
    expect(r.made[0]).toMatchObject({ width: 386, height: 388 });
    const moves = r.calls
      .filter((c) => c.op === 'translate')
      .map((c) => c.args as [number, number]);
    // Row 2 centered 24 1/16 in. across: shown at 385 px and wrapped to 385 - 386 = -1 px.
    expect(moves).toContainEqual([385, 388 - 18.125 * 16]);
    expect(moves).toContainEqual([-1, 388 - 18.125 * 16]);
  });

  it('diagonal: drawn as the stack unit, the texture laid turned 45 degrees', () => {
    const r = recorder();
    const t = paintTileUnit(unit('diagonal'), IMAGE, '#ffffff', r.make, 16);
    expect(t).toMatchObject({ widthInches: 24.125, heightInches: 12.125, rotation: 45 });
    for (const c of r.calls.filter((x) => x.op === 'rotate'))
      expect(Math.abs(c.args[0] as number)).toBe(0);
  });

  it('herringbone: tiles drawn at right angles to each other', () => {
    const r = recorder();
    paintTileUnit(unit('herringbone'), IMAGE, '#ffffff', r.make, 16);
    const angles = new Set(
      r.calls
        .filter((c) => c.op === 'rotate')
        .map((c) => Math.round(((c.args[0] as number) * 180) / Math.PI)),
    );
    expect([...angles].sort((a, b) => a - b)).toEqual([-45, 45]);
  });

  it('keeps a long unit within the largest texture side', () => {
    const r = recorder();
    const big = tilePatternUnit({ pattern: 'stack', width: 48, length: 240, grout: 0 })!;
    paintTileUnit(big, IMAGE, '#ffffff', r.make, 16);
    expect(r.made[0]!.width).toBe(2048);
  });

  it('answers null when the canvas has no 2D context', () => {
    expect(
      paintTileUnit(unit('stack'), IMAGE, '#ffffff', (width, height) => ({
        width,
        height,
        getContext: () => null,
      })),
    ).toBeNull();
  });
});
