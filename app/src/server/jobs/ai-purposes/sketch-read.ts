// EZD-3150 (2.5D build spec "Starting a model" item 2: "Walls are traced over it with the Wall tool, or detected
// automatically and then confirmed"; decision "Spec Q3. Layout import": automatic detection in v1, by AI, because hand
// drawings are not to scale; AC-EZD-3150-1..4): the sketch read, layout.read_sketch, written as panel-read.ts. The
// sketch is the plan image placed by EZD-3073, a source_file in the sources bucket; the runner checks the path is inside
// the job's company and project (assertPathsInJob), so the read never opens another company's or project's file.
// Claude answers corners, walls, openings and written dimensions; each written length is read by the shared
// feet-and-inches parser (@ezdraft/geometry parseLength), and one it cannot read keeps its text with no value. Nothing
// is written to the model. A missing, empty, oversized or non-JPEG/PNG file (a PDF page included), or a reply with no
// walls, answers `unreadable`. The reply's names are passed through as given, so a wall naming a corner that is not
// listed, or an opening on a wall that is not listed, is refused by the output schema and the job fails
// (invalid_result). Safe to run twice: it reads the file and writes nothing.
// EZD-3154 (spec "Starting a model" item 2; ticket "Drawn to scale ... gives the solver the underlay's scale"): the
// corner pixels must be the stored image's own pixels, the ones the underlay's scale is set in (EZD-3073). The model
// sees an image larger than its limit only shrunk, so its pixels would not be the stored image's. A sketch over the
// limit (SKETCH_READ_LONG_EDGE on its long side or SKETCH_READ_MAX_PIXELS in all) is sent shrunk to fit by the read
// itself, and each corner is scaled back by the same factor. An image sharp cannot open is sent as it is.
import { parseLength } from '@ezdraft/geometry';
import sharp from 'sharp';
import { z } from 'zod';
import { sniffPhotoKind } from '../../../lib/assistant/photo-rules';
import {
  SKETCH_MAX_BYTES,
  SKETCH_OPENING_KINDS,
  SKETCH_READ_PURPOSE,
  SKETCH_TEXT_MAX,
  sketchReadOutputSchema,
  type SketchDimension,
  type SketchImageType,
  type SketchOpening,
  type SketchOpeningKind,
  type SketchReadOutput,
} from '../../../lib/sketch/sketch-read';
import { callClaudeJson } from '../../ai';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import { storagePathSchema, type StoragePath } from '../storage-path';
import type { AiPurpose } from './index';

export type SketchReadInput = { image: StoragePath };

type ReadImage = (target: StoragePath) => Promise<Uint8Array | null>;

const READ_KEY = '__ezdSketchReadImage';

/** Test seam: how the read gets the stored sketch (null restores the sources bucket read). */
export function setSketchImageReader(fn: ReadImage | null): void {
  const g = globalThis as unknown as Record<string, ReadImage | undefined>;
  if (fn === null) delete g[READ_KEY];
  else g[READ_KEY] = fn;
}

const bucketRead: ReadImage = async (target) => {
  const { data, error } = await createJobsDbClient()
    .storage.from(target.bucket)
    .download(target.path);
  if (error) {
    const status =
      (error as { status?: unknown; statusCode?: unknown }).status ??
      (error as { statusCode?: unknown }).statusCode;
    if (Number(status) === 404 || Number(status) === 400) return null;
    throw new JobError('storage_unavailable', { retry: true });
  }
  return new Uint8Array(await data.arrayBuffer());
};

const inputSchema = z
  .object({ image: storagePathSchema.refine((p) => p.bucket === 'sources') })
  .strict();

/** The sketch's bytes when it is a JPEG or PNG within the limit, with the type its first bytes show; else null. */
async function readSketch(
  input: SketchReadInput,
): Promise<{ data: Uint8Array; mediaType: SketchImageType } | null> {
  const read =
    (globalThis as unknown as Record<string, ReadImage | undefined>)[READ_KEY] ?? bucketRead;
  const bytes = await read(input.image);
  if (bytes === null || bytes.byteLength === 0 || bytes.byteLength > SKETCH_MAX_BYTES) return null;
  const kind = sniffPhotoKind(bytes.subarray(0, 12));
  if (kind === 'jpeg') return { data: bytes, mediaType: 'image/jpeg' };
  if (kind === 'png') return { data: bytes, mediaType: 'image/png' };
  return null;
}

/** The model's image limit: 1,568 px on the long edge and about 1.15 megapixels (Q-0637 photo row; vault/research
 * R-056 "Images above the tier limits are downscaled"). */
export const SKETCH_READ_LONG_EDGE = 1568;
export const SKETCH_READ_MAX_PIXELS = 1_150_000;
/** The most pixels opened from a stored sketch (the plan image upload's own limit is in bytes). */
const SKETCH_OPEN_MAX_PIXELS = 100_000_000;

/** The size a width x height image is sent at: unchanged within the limit, else shrunk to fit, keeping its shape. */
export function sketchSendSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(
    1,
    SKETCH_READ_LONG_EDGE / Math.max(width, height),
    Math.sqrt(SKETCH_READ_MAX_PIXELS / (width * height)),
  );
  if (k >= 1) return { width, height };
  return { width: Math.max(1, Math.floor(width * k)), height: Math.max(1, Math.floor(height * k)) };
}

/** The sketch as it is sent, with the factor from its pixels back to the stored image's (1 when sent unchanged). */
async function fitSketch(sketch: {
  data: Uint8Array;
  mediaType: SketchImageType;
}): Promise<{ image: { data: Uint8Array; mediaType: SketchImageType }; factor: number }> {
  try {
    const meta = await sharp(sketch.data, { limitInputPixels: SKETCH_OPEN_MAX_PIXELS }).metadata();
    if (!meta.width || !meta.height) return { image: sketch, factor: 1 };
    // The size as shown: the underlay draws the image turned by its EXIF orientation (createImageBitmap from-image).
    const turned = (meta.orientation ?? 1) >= 5;
    const width = turned ? meta.height : meta.width;
    const height = turned ? meta.width : meta.height;
    const to = sketchSendSize(width, height);
    if (to.width === width && to.height === height) return { image: sketch, factor: 1 };
    const out = await sharp(sketch.data, { limitInputPixels: SKETCH_OPEN_MAX_PIXELS })
      .rotate()
      .resize({ width: to.width, height: to.height, fit: 'fill' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90 })
      .toBuffer();
    return {
      image: { data: new Uint8Array(out.buffer, out.byteOffset, out.byteLength), mediaType: 'image/jpeg' },
      factor: width / to.width,
    };
  } catch {
    return { image: sketch, factor: 1 };
  }
}

// The reply's shape only. Names are kept as given (checked by the output schema); a value the reply leaves empty is
// null, an opening of a kind not listed is left out.
const name = z.union([z.string(), z.number()]).transform((v) => String(v).trim());
const text = z
  .union([z.string(), z.number()])
  .nullable()
  .optional()
  .transform((v) => {
    const t = v === null || v === undefined ? '' : String(v).trim();
    return t === '' ? null : t;
  });

const replySchema = z.object({
  corners: z
    .array(z.object({ id: name, x: z.number(), y: z.number() }))
    .nullable()
    .optional(),
  walls: z
    .array(z.object({ id: name, from: name, to: name }))
    .nullable()
    .optional(),
  openings: z
    .array(
      z.object({
        kind: z.string().nullable().optional(),
        wall: name,
        at: z.number().nullable().optional(),
        width: text,
      }),
    )
    .nullable()
    .optional(),
  dimensions: z
    .array(
      z.object({
        text,
        wall: name.nullable().optional(),
        from: name.nullable().optional(),
        to: name.nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
});

export const SKETCH_READ_PROMPT = [
  'You read a hand-drawn floor plan sketch of a house remodel for a contractor. The drawing is not to scale.',
  'List every corner where walls meet or end, as a point in image pixels from the top-left of the image (x right,',
  'y down). List every wall as the pair of corners it joins. List every door, window or cased opening: its kind',
  '("door", "window" or "cased_opening"), the wall it is on, where its center sits along that wall as a fraction',
  'from the wall\'s "from" corner (0) to its "to" corner (1), and its width exactly as written, or null if none.',
  "List every written dimension: its text exactly as written (for example 12'6\" or 10'), and the wall it",
  'measures, or the two corners it spans when it does not measure one wall. Do not measure the drawing and do not',
  'invent dimensions that are not written. Answer with JSON only:',
  '{"corners":[{"id":"c1","x":120,"y":80}],"walls":[{"id":"w1","from":"c1","to":"c2"}],',
  '"openings":[{"kind":"door","wall":"w1","at":0.5,"width":"3\'"}],',
  '"dimensions":[{"text":"10\'","wall":"w1"},{"text":"22\'","from":"c1","to":"c3"}]}',
].join('\n');

/** The written length in inches, or null when the shared parser cannot read it. */
function inchesOf(written: string | null): number | null {
  if (written === null) return null;
  const read = parseLength(written, 'wall_room');
  return read.ok ? read.inches : null;
}

const openingKind = (kind: string | null | undefined): SketchOpeningKind | null => {
  const k = (kind ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return (SKETCH_OPENING_KINDS as readonly string[]).includes(k) ? (k as SketchOpeningKind) : null;
};

const clip = (s: string): string => s.slice(0, SKETCH_TEXT_MAX);

export const sketchReadPurpose: AiPurpose<SketchReadInput, SketchReadOutput> = {
  purpose: SKETCH_READ_PURPOSE,
  input: inputSchema,
  output: sketchReadOutputSchema,
  async run(ctx, input) {
    const sketch = await readSketch(input);
    if (sketch === null) return { status: 'unreadable' };
    const { image, factor } = await fitSketch(sketch);
    const { data: reply } = await callClaudeJson(
      ctx,
      {
        purpose: SKETCH_READ_PURPOSE,
        model: 'sonnet',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: SKETCH_READ_PROMPT },
              { type: 'image', image },
            ],
          },
        ],
        maxTokens: 8000,
      },
      replySchema,
    );
    const walls = reply.walls ?? [];
    if (walls.length === 0) return { status: 'unreadable' };

    const openings: SketchOpening[] = [];
    for (const o of reply.openings ?? []) {
      const kind = openingKind(o.kind);
      if (kind === null) continue;
      const widthText = o.width === null ? null : clip(o.width);
      openings.push({
        kind,
        wall: o.wall,
        at: Math.min(1, Math.max(0, o.at ?? 0.5)),
        widthText,
        widthIn: inchesOf(widthText),
      });
    }

    const dimensions: SketchDimension[] = [];
    for (const d of reply.dimensions ?? []) {
      if (d.text === null) continue;
      const measures =
        d.wall !== null && d.wall !== undefined && d.wall !== ''
          ? { wall: d.wall }
          : { from: d.from ?? '', to: d.to ?? '' };
      const written = clip(d.text);
      dimensions.push({ text: written, inches: inchesOf(written), measures });
    }

    return {
      status: 'read',
      corners: (reply.corners ?? []).map((c) => ({ id: c.id, x: c.x * factor, y: c.y * factor })),
      walls: walls.map((w) => ({ id: w.id, from: w.from, to: w.to })),
      openings,
      dimensions,
    };
  },
};
