// EZD-727 (phase-07 EZD-727 "the max file MB check with a clear error, naming tokens {sheet} and {discipline}, permit
// size fixed at 24x36"; S15c Max file size, Minimum scale check, Stamp box size and position; 08 Department submittal
// rules, settings 1, 5 and 9; vault/build/assumptions/EZD-727.md): what a submittal profile enforces when a set is
// exported and issued. Pure; browser and server.
//
// - Minimum scale: each plan viewport whose scale is below the profile's minimum (Broward 3/16" = 1'-0"). Not to scale
//   viewports and elevations are not checked; equal to the minimum passes.
// - Max file size: a file over the limit is split further by whole sheets, in set order, into the fewest files under
//   the limit, named " part 1", " part 2" (packBySize). A single sheet over the limit is not split: the file is
//   written and the export result and the issue checklist warn. 1 MB = 1,000,000 bytes.
// - Stamp box: the profile's department stamp area. The S15c default (3" x 3" bottom right) is the title block's own
//   stamp area; any other size or place is drawn in that corner of the sheet's drawing area, and the drawings move
//   clear of it.
import type { SheetArea, SheetSize, ViewportKind, ViewportScale } from '@ezdraft/geometry';
import { sheetDrawingArea } from '../sheets/sheet-set';
import { viewportScaleFactor } from '../sheets/viewport';
import { fileName, type SubmittalProfile } from './profiles';

export const BYTES_PER_MB = 1_000_000;

// ---------------------------------------------------------------------------------------------------------------
// Minimum scale

export type ScaledViewport = { sheet: string; kind: ViewportKind; scale: ViewportScale };
export type BelowScale = { sheet: string; scale: ViewportScale };

// Inches on paper per foot of model, or null for not to scale.
export function inchesPerFoot(scale: ViewportScale): number | null {
  const f = viewportScaleFactor(scale);
  return f === null ? null : f * 12;
}

// The plan viewports below the minimum (inches per foot), in the order given. None without a minimum.
export function belowMinimumScale(
  minInPerFt: number | null,
  viewports: readonly ScaledViewport[],
): BelowScale[] {
  if (minInPerFt === null) return [];
  const out: BelowScale[] = [];
  for (const v of viewports) {
    if (v.kind !== 'plan') continue;
    const ipf = inchesPerFoot(v.scale);
    // A small tolerance so 3/16 stored as 0.1875 equals the 3/16 viewport.
    if (ipf !== null && ipf < minInPerFt - 1e-9) out.push({ sheet: v.sheet, scale: v.scale });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Max file size

export const limitBytes = (maxFileMb: number): number => Math.floor(maxFileMb * BYTES_PER_MB);

// Megabytes to one decimal, as the warning prints them.
export const megabytes = (bytes: number): number => Math.round((bytes / BYTES_PER_MB) * 10) / 10;

export type Packed<T> = { items: T[]; bytes: Uint8Array };

// The items split into the fewest runs, in order, whose rendered files are at most `limit` bytes, each with its bytes.
// A single item over the limit is a run of its own (the caller warns). `render` writes the file of a run; the whole
// list is tried first, then runs grow one item at a time while they fit (for files that grow with each page this is
// the fewest runs).
export async function packBySize<T>(
  items: readonly T[],
  limit: number | null,
  render: (run: readonly T[]) => Promise<Uint8Array>,
): Promise<Packed<T>[]> {
  if (items.length === 0) return [];
  const whole = await render(items);
  if (limit === null || whole.length <= limit || items.length === 1) return [{ items: [...items], bytes: whole }];
  const out: Packed<T>[] = [];
  let cur: Packed<T> | null = null;
  for (const item of items) {
    if (cur === null) {
      cur = { items: [item], bytes: await render([item]) };
      continue;
    }
    const next: T[] = [...cur.items, item];
    const bytes = await render(next);
    if (bytes.length <= limit) cur = { items: next, bytes };
    else {
      out.push(cur);
      cur = { items: [item], bytes: await render([item]) };
    }
  }
  if (cur !== null) out.push(cur);
  return out;
}

// The name of part `n` of a file split for size: " part n" at the end, kept whole when the name is shortened to the
// profile's length limit, and in capitals when the profile names in capitals.
export function partName(
  name: string,
  n: number,
  opts: { upper: boolean; maxLength: number | null },
): string {
  return fileName(name.replace(/\.pdf$/i, ''), {}, { ...opts, suffix: `part ${n}` });
}

// The Storage key of part `n` (keys stay plain; the display name is in the result).
export const partKey = (key: string, n: number): string => `${key}-part-${n}`;

// A file the profile's limit could not be met for (one sheet over it).
export type FileSizeWarning = {
  // The file name, ".pdf" included.
  file: string;
  mb: number;
  limitMb: number;
  profile: string;
};

// ---------------------------------------------------------------------------------------------------------------
// Stamp box

export type StampProfile = Pick<SubmittalProfile, 'stampBoxWidthIn' | 'stampBoxHeightIn' | 'stampBoxPosition'>;

// The S15c default stamp box: 3" x 3", bottom right above the title block (the title block's stamp area).
export function isDefaultStamp(p: StampProfile): boolean {
  return p.stampBoxWidthIn === 3 && p.stampBoxHeightIn === 3 && p.stampBoxPosition === 'bottom_right';
}

// The clear space between the stamp box and the drawings, in paper inches.
export const STAMP_GAP_IN = 0.25;

// The profile's stamp box on a sheet in paper inches (y down), or null for the default (the title block's own).
export function stampBoxArea(size: SheetSize, p: StampProfile): SheetArea | null {
  if (isDefaultStamp(p)) return null;
  const a = sheetDrawingArea(size);
  const width = Math.min(p.stampBoxWidthIn, a.width);
  const height = Math.min(p.stampBoxHeightIn, a.height);
  const left = p.stampBoxPosition === 'top_left' || p.stampBoxPosition === 'bottom_left';
  const top = p.stampBoxPosition === 'top_left' || p.stampBoxPosition === 'top_right';
  return {
    x: left ? a.x : a.x + a.width - width,
    y: top ? a.y : a.y + a.height - height,
    width,
    height,
  };
}

// A drawing area moved clear of the stamp box: a box at the top pushes the area down, one at the bottom lifts its
// bottom edge, by the box's height and the gap, where they overlap.
export function clearOfStamp(area: SheetArea, box: SheetArea | null): SheetArea {
  if (box === null) return area;
  const overlapsX = box.x < area.x + area.width && box.x + box.width > area.x;
  if (!overlapsX) return area;
  const boxBottom = box.y + box.height + STAMP_GAP_IN;
  const boxTop = box.y - STAMP_GAP_IN;
  const areaBottom = area.y + area.height;
  const mid = area.y + area.height / 2;
  if (box.y + box.height / 2 < mid) {
    if (boxBottom <= area.y) return area;
    return { ...area, y: boxBottom, height: Math.max(0, areaBottom - boxBottom) };
  }
  if (boxTop >= areaBottom) return area;
  return { ...area, height: Math.max(0, boxTop - area.y) };
}
