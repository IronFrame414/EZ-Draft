// EZD-1116 (S08b Controls Download "Downloads the full-resolution image with the 'For illustration; drawings govern'
// label burned in"; S08b Validation "Label 'AI rendering · For illustration; drawings govern' always on the image and on
// downloads"; S08b Decision 6; 08 Exports Single render "PNG / JPG, With 'For illustration; drawings govern' label";
// AC-EZD-1116-1; vault/build/assumptions/EZD-1116.md Settled "Download": "Full output in its stored format with the
// S08b label composited by sharp from an SVG label with outlined text ... file name '{code} {name}.{ext}'").
// The render's full file, read under the member's session (RLS keeps it to the caller's company and project scope),
// with the Render view's label pill drawn on its bottom-left corner. The label is SVG with the text as glyph outlines
// (fontkit), so the rasteriser needs no font. The stored file is never changed.
import 'server-only';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { create, type Font } from 'fontkit';
import sharp from 'sharp';
import type { Database } from '../db/database.types';
import { en } from '../messages/catalogs/en';
import { readObject } from '../storage/objects';
import { RENDERS_BUCKET } from './paths';

type Client = SupabaseClient<Database>;

/** The Render view's label text (the same message the screen shows). */
export const LABEL_TEXT = en['office.render_view.label'];

// The pill as RenderView.module.css draws it over the image (.label: 14 px from the left and bottom, 7 px by 12 px
// padding, 12 px text, 8 px corners, --ez-surface on --ez-ink), at a scale of one CSS pixel per 1000th of the image
// width and never below 1 (vault/build/assumptions/EZD-1116.md).
export const LABEL_CSS = { inset: 14, padX: 12, padY: 7, text: 12, radius: 8 } as const;
export const LABEL_SCALE_WIDTH = 1000;
const SURFACE = '#ffffff';
const INK = '#14171c';

const FONT_FILE = new URL('../../styles/fonts/instrument-sans-latin-500-normal.woff2', import.meta.url);
let fontCache: Font | null = null;
function labelFont(): Font {
  fontCache ??= create(readFileSync(FONT_FILE));
  return fontCache;
}

export type LabelBox = { x: number; y: number; width: number; height: number };

const n = (v: number): string => String(Math.round(v * 100) / 100);

/** The label's scale for an image of this width: image pixels per CSS pixel of the on-screen pill. */
export function labelScale(imageWidth: number): number {
  return Math.max(1, imageWidth / LABEL_SCALE_WIDTH);
}

/** The pill's outline and text, laid out for an image of this size. The box is in whole image pixels. */
export function labelLayout(
  imageWidth: number,
  imageHeight: number,
  text: string = LABEL_TEXT,
): { box: LabelBox; svg: string } {
  const k = labelScale(imageWidth);
  const font = labelFont();
  const size = LABEL_CSS.text * k;
  const em = size / font.unitsPerEm;
  const run = font.layout(text);
  const textWidth = run.positions.reduce((s, p) => s + p.xAdvance, 0) * em;
  const ascender = font.ascent * em;
  const descender = font.descent * em;
  const lineHeight = ascender - descender;
  const width = Math.min(imageWidth, Math.ceil(textWidth + 2 * LABEL_CSS.padX * k));
  const height = Math.min(imageHeight, Math.ceil(lineHeight + 2 * LABEL_CSS.padY * k));
  const x = Math.max(0, Math.round(LABEL_CSS.inset * k));
  const y = Math.max(0, imageHeight - Math.round(LABEL_CSS.inset * k) - height);
  // The SVG covers the box only; sharp places it at (x, y).
  let pen = LABEL_CSS.padX * k;
  const baseline = LABEL_CSS.padY * k + ascender;
  let d = '';
  run.glyphs.forEach((glyph, i) => {
    const p = run.positions[i]!;
    d += glyph.path.transform(em, 0, 0, -em, pen + p.xOffset * em, baseline - p.yOffset * em).toSVG();
    pen += p.xAdvance * em;
  });
  const r = Math.min(LABEL_CSS.radius * k, height / 2);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect x="0" y="0" width="${width}" height="${height}" rx="${n(r)}" ry="${n(r)}" fill="${SURFACE}"/>` +
    `<path d="${d}" fill="${INK}"/></svg>`;
  return { box: { x, y, width, height }, svg };
}

export type DownloadFormat = 'png' | 'jpeg' | 'webp';
const EXT: Record<DownloadFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const CONTENT_TYPE: Record<DownloadFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
/** JPEG and lossy WebP are written again at this quality (vault/build/assumptions/EZD-1116.md). */
export const DOWNLOAD_QUALITY = 92;

export type LabeledImage = {
  bytes: Uint8Array;
  format: DownloadFormat;
  ext: string;
  contentType: string;
  box: LabelBox;
};

export class UnsupportedRenderFormat extends Error {
  constructor() {
    super('unsupported_render_format');
  }
}

/** The image with the label burned in, in the image's own format and size (no rotation, resize or flattening). */
export async function burnLabel(input: Uint8Array, text: string = LABEL_TEXT): Promise<LabeledImage> {
  const meta = await sharp(input).metadata();
  const format = meta.format;
  if (format !== 'png' && format !== 'jpeg' && format !== 'webp') throw new UnsupportedRenderFormat();
  const { width, height } = meta;
  if (width === undefined || height === undefined) throw new UnsupportedRenderFormat();
  const { box, svg } = labelLayout(width, height, text);
  let out = sharp(input).composite([{ input: Buffer.from(svg), left: box.x, top: box.y }]);
  // Compositing adds an alpha channel; a file without one is written without one, as it was stored.
  if (meta.hasAlpha !== true)
    out = sharp(await out.png({ compressionLevel: 1 }).toBuffer()).removeAlpha();
  if (format === 'png') out = out.png();
  else if (format === 'jpeg') out = out.jpeg({ quality: DOWNLOAD_QUALITY });
  else out = out.webp({ quality: DOWNLOAD_QUALITY });
  const bytes = new Uint8Array(await out.toBuffer());
  return { bytes, format, ext: EXT[format], contentType: CONTENT_TYPE[format], box };
}

// The characters a file name may not hold (08 Submittal profile settings 3, the same strip as the sheet files).
// eslint-disable-next-line no-control-regex -- control characters are stripped on purpose.
const UNSAFE = /[/?<>\\:*|",#\u0000-\u001f]/g;

/** "{code} {name}.{ext}": the code shown as K-01; a missing part is left out, and "render" stands in for both. */
export function downloadFileName(code: string | null, name: string | null, ext: string): string {
  const shown = code === null ? null : /^[A-Z]\d{2}$/.test(code) ? `${code[0]}-${code.slice(1)}` : code;
  const base = [shown, name]
    .filter((s): s is string => s !== null && s.trim() !== '')
    .join(' ')
    .replace(UNSAFE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${base === '' ? 'render' : base}.${ext}`;
}

/** An attachment header with an ASCII fallback and the UTF-8 name (RFC 6266, RFC 5987). */
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export type RenderDownload = {
  tenantId: string;
  code: string | null;
  name: string | null;
  bytes: Uint8Array;
};

/** The render's stored full file and what names it, or null when the render is not this project's or has no file. */
export async function readRenderDownload(
  client: Client,
  projectId: string,
  renderId: string,
): Promise<RenderDownload | null> {
  const row = await client
    .from('render')
    .select('tenant_id, code, name, output_path')
    .eq('project_id', projectId)
    .eq('id', renderId)
    .maybeSingle();
  if (row.error) throw row.error;
  if (row.data?.output_path == null) return null;
  const bytes = await readObject(client, { bucket: RENDERS_BUCKET, path: row.data.output_path });
  if (bytes === null) return null;
  return { tenantId: row.data.tenant_id, code: row.data.code, name: row.data.name, bytes };
}
