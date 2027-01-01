// EZD-3148 (2.5D build spec "Rendering pipeline > Render worker": "One pinned Blender version. Upgrades are tested on a
// fixed set of scenes first."; AC-EZD-3148-1..3; vault/build/assumptions/EZD-3148.md): the check a person runs before
// changing the pin (BLENDER_VERSION, blender-version.ts).
//
//   verify-blender <blender path> [--out <folder>]
//
// renders each fixed scene of worker/scenes (SCENES, in that order) with the Blender program at the path given, through
// the same runner a job uses (blender-runner.ts), writes each image to <out>/<scene>.png (default worker/scenes/output,
// beside the stored references in worker/scenes/references/<scene>.png), and prints one line per scene: done or failed,
// the image size, and the share of pixels that differ from the reference. It never passes or fails on the difference:
// the exit code is 1 only when a scene failed to render. It reads no worker settings, needs no worker key, never
// contacts the server and never checks the program's version against the pin, since the point is to try another one.
// Each scene is copied to a fresh temporary folder first, so the committed folders are never written to.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { BlenderRunError, createBlenderRunner } from './blender-runner.ts';
import { BLENDER_VERSION, readBlenderVersion } from './blender-version.ts';
import { say, type Logger } from './logger.ts';
import type { RenderTier } from './runner.ts';

/** The fixed scenes, in the order they render. Preview is the low-quality level (spec "Image rules"). */
export const SCENES: readonly { name: string; tier: RenderTier }[] = [
  { name: '1-neutral', tier: 'standard' },
  { name: '2-materials', tier: 'standard' },
  { name: '3-preview', tier: 'fast' },
];

/** The committed scene folders. */
export const SCENES_DIR = fileURLToPath(new URL('../scenes/', import.meta.url));
/** The folder under the scenes folder that holds the stored reference images, one <scene>.png each. */
export const REFERENCES_FOLDER = 'references';
/** The default output folder under the scenes folder (not committed). */
export const OUTPUT_FOLDER = 'output';

export type SceneResult =
  | {
      scene: string;
      status: 'done';
      width: number;
      height: number;
      /** Pixels that differ from the reference, of `width` x `height`; null when there is nothing to compare with. */
      differing: number | null;
      reference: 'compared' | 'missing' | 'unreadable' | { width: number; height: number };
    }
  | { scene: string; status: 'failed'; reason: string };

export const VERIFY_MESSAGES = {
  start: (found: string | null) =>
    found === null
      ? `Rendering ${SCENES.length} fixed scenes. The program did not report a Blender version. The pinned version is ${BLENDER_VERSION}.`
      : `Rendering ${SCENES.length} fixed scenes with Blender ${found}. The pinned version is ${BLENDER_VERSION}.`,
  line: (r: SceneResult): string => {
    if (r.status === 'failed') return `${r.scene}: failed (${r.reason})`;
    const head = `${r.scene}: done, ${r.width} x ${r.height}`;
    if (r.reference === 'missing') return `${head}, no reference image`;
    if (r.reference === 'unreadable') return `${head}, the reference image could not be read`;
    if (r.reference !== 'compared')
      return `${head}, the reference is ${r.reference.width} x ${r.reference.height}, so pixels were not compared`;
    const total = r.width * r.height;
    const share = ((100 * r.differing!) / total).toFixed(2);
    return `${head}, ${r.differing} of ${total} pixels differ from the reference (${share}%)`;
  },
  end: (out: string) =>
    `Images are in ${out}. Compare them with the references before changing the pinned version.`,
} as const;

// ---- PNG reading, enough for Blender's output: 8 or 16 bits, gray, gray and alpha, RGB or RGBA, not interlaced.

export type DecodedPng = { width: number; height: number; /** RGBA, 16 bits a channel. */ pixels: Uint16Array };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** The pixels of a PNG; throws `png_unreadable` on anything else. */
export function decodePng(bytes: Uint8Array): DecodedPng {
  const bad = () => new Error('png_unreadable');
  if (bytes.length < 8 || !PNG_SIGNATURE.every((v, i) => bytes[i] === v)) throw bad();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let header: { width: number; height: number; depth: number; type: number } | null = null;
  const data: Uint8Array[] = [];
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (body.length !== length) throw bad();
    if (type === 'IHDR') {
      if (length < 13 || body[10] !== 0 || body[11] !== 0 || body[12] !== 0) throw bad();
      header = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), depth: body[8]!, type: body[9]! };
    } else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (header === null || data.length === 0) throw bad();
  const { width, height, depth, type } = header;
  const channels = CHANNELS[type];
  if (channels === undefined || (depth !== 8 && depth !== 16) || width === 0 || height === 0) throw bad();
  const bpp = (channels * depth) / 8;
  const stride = width * bpp;
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(inflateSync(Buffer.concat(data)));
  } catch {
    throw bad();
  }
  if (raw.length < (stride + 1) * height) throw bad();
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i]!;
      const a = i >= bpp ? rows[out + i - bpp]! : 0;
      const b = y > 0 ? rows[out - stride + i]! : 0;
      const c = i >= bpp && y > 0 ? rows[out - stride + i - bpp]! : 0;
      let v: number;
      if (filter === 0) v = x;
      else if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else if (filter === 4) v = x + paeth(a, b, c);
      else throw bad();
      rows[out + i] = v & 0xff;
    }
  }
  const pixels = new Uint16Array(width * height * 4);
  const sample = (p: number, ch: number) =>
    depth === 8 ? rows[p * bpp + ch]! * 257 : (rows[p * bpp + ch * 2]! << 8) | rows[p * bpp + ch * 2 + 1]!;
  for (let p = 0; p < width * height; p++) {
    const g = sample(p, 0);
    const rgba =
      channels === 1
        ? [g, g, g, 65535]
        : channels === 2
          ? [g, g, g, sample(p, 1)]
          : channels === 3
            ? [g, sample(p, 1), sample(p, 2), 65535]
            : [g, sample(p, 1), sample(p, 2), sample(p, 3)];
    pixels.set(rgba, p * 4);
  }
  return { width, height, pixels };
}

/** How many pixels of two images of the same size differ in any channel. */
export function differingPixels(a: DecodedPng, b: DecodedPng): number {
  let n = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    const i = p * 4;
    if (
      a.pixels[i] !== b.pixels[i] ||
      a.pixels[i + 1] !== b.pixels[i + 1] ||
      a.pixels[i + 2] !== b.pixels[i + 2] ||
      a.pixels[i + 3] !== b.pixels[i + 3]
    )
      n++;
  }
  return n;
}

// ---- The command.

export type VerifyOptions = {
  /** The Blender program's full path. */
  program: string;
  /** The scene folders (default SCENES_DIR); references sit in its REFERENCES_FOLDER. */
  scenesDir?: string;
  /** Where the images are written (default <scenesDir>/output). */
  outDir?: string;
  /** Where each scene's temporary job folder is made (default the system's temporary folder). */
  tmpRoot?: string;
  /** Each printed line (default the console). */
  print?: (line: string) => void;
};

export type VerifyReport = { results: SceneResult[]; outDir: string; exitCode: 0 | 1 };

const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {} };

async function compare(image: Uint8Array, referenceFile: string): Promise<SceneResult & { status: 'done' }> {
  const mine = decodePng(image);
  const base = { status: 'done' as const, width: mine.width, height: mine.height };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(referenceFile));
  } catch {
    return { scene: '', ...base, differing: null, reference: 'missing' };
  }
  let ref: DecodedPng;
  try {
    ref = decodePng(bytes);
  } catch {
    return { scene: '', ...base, differing: null, reference: 'unreadable' };
  }
  if (ref.width !== mine.width || ref.height !== mine.height)
    return { scene: '', ...base, differing: null, reference: { width: ref.width, height: ref.height } };
  return { scene: '', ...base, differing: differingPixels(mine, ref), reference: 'compared' };
}

export async function verifyBlender(options: VerifyOptions): Promise<VerifyReport> {
  const scenesDir = options.scenesDir ?? SCENES_DIR;
  const outDir = options.outDir ?? join(scenesDir, OUTPUT_FOLDER);
  const print = options.print ?? say;
  const runner = createBlenderRunner({ program: options.program, log: quiet, gpuLabel: 'verify-blender' });
  print(VERIFY_MESSAGES.start(await readBlenderVersion(options.program)));
  await mkdir(outDir, { recursive: true });
  const results: SceneResult[] = [];
  for (const scene of SCENES) {
    const folder = await mkdtemp(join(options.tmpRoot ?? tmpdir(), `ezdraft-verify-${scene.name}-`));
    let result: SceneResult;
    try {
      await cp(join(scenesDir, scene.name), folder, { recursive: true });
      const { bytes } = await runner.run({ tier: scene.tier, folder, instruction: null, style: null });
      await writeFile(join(outDir, `${scene.name}.png`), bytes);
      result = { ...(await compare(bytes, join(scenesDir, REFERENCES_FOLDER, `${scene.name}.png`))), scene: scene.name };
    } catch (e) {
      const reason = e instanceof BlenderRunError ? e.code : e instanceof Error ? e.message : 'error';
      result = { scene: scene.name, status: 'failed', reason };
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
    results.push(result);
    print(VERIFY_MESSAGES.line(result));
  }
  print(VERIFY_MESSAGES.end(outDir));
  return { results, outDir, exitCode: results.some((r) => r.status === 'failed') ? 1 : 0 };
}
