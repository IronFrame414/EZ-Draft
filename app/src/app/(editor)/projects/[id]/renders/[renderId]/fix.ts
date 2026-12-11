// EZD-1113 (S08b Controls "Fix marked area | Runs a targeted regenerate on the masked area with optional instruction.
// Creates a new version.", "Regenerate | Reruns with the same settings ... New version."; AC-EZD-1113-2). The two
// presses, loaded on the press (not part of the page's first load):
// - Fix: the route makes the new render with this render's output as its guide and answers the guide's pixel size;
//   the painted strokes go up as mask.png at that size (white where painted, black elsewhere: the Render setup's mask,
//   lazy/render-setup/generate.ts), then the route queues it.
// - Regenerate: one call; the route copies the settings, guide image and mask and queues it.
// Each answers the new render's id.
import { uploadFile, type SignedUpload } from '../../../../../../lib/storage/upload';
import type { MaskStroke } from './render-view';

/** The mask image at `frame`'s size (the guide image's) from the painted strokes. */
export type MaskImager = (
  strokes: readonly MaskStroke[],
  frame: { width: number; height: number },
) => Promise<Blob>;

export const canvasMaskImage: MaskImager = (strokes, frame) =>
  new Promise((resolve, reject) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(frame.width));
    c.height = Math.max(1, Math.round(frame.height));
    const g = c.getContext('2d');
    if (g === null) {
      reject(new Error('render_view.mask_2d'));
      return;
    }
    g.fillStyle = '#000000';
    g.fillRect(0, 0, c.width, c.height);
    const sx = c.width;
    const sy = c.height;
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const k of strokes) {
      const first = k.points[0];
      if (first === undefined) continue;
      g.lineWidth = k.size * sx;
      g.beginPath();
      g.moveTo(first[0] * sx, first[1] * sy);
      if (k.points.length === 1) {
        g.arc(first[0] * sx, first[1] * sy, (k.size * sx) / 2, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      for (const p of k.points.slice(1)) g.lineTo(p[0] * sx, p[1] * sy);
      g.stroke();
    }
    c.toBlob((b) => (b === null ? reject(new Error('render_view.mask_png')) : resolve(b)), 'image/png');
  });

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  credentials: 'same-origin',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// EZD-1714 (AC-EZD-1714-2, -4): the credit refusals the screen explains: a trialing company cannot render, and an
// extra needs the confirm on Render setup (Fix and Regenerate have none). Any other failure is http_<status>.
const CREDIT_REFUSALS = new Set(['render_trial', 'render_extra_confirm']);
async function failure(res: Response): Promise<Error> {
  const code = await res
    .json()
    .then((b: { error?: { code?: unknown } }) => b?.error?.code)
    .catch(() => undefined);
  return new Error(typeof code === 'string' && CREDIT_REFUSALS.has(code) ? code : `http_${res.status}`);
}

export async function runFix(o: {
  /** /api/projects/<id>/renders/<renderId> */
  base: string;
  strokes: readonly MaskStroke[];
  instructions: string;
  fetchImpl: typeof fetch;
  maskImage?: MaskImager;
}): Promise<string> {
  const typed = o.instructions.trim();
  const start = await o.fetchImpl(
    `${o.base}/regenerate`,
    post({ mode: 'fix', step: 'start', instructions: typed === '' ? null : typed }),
  );
  if (start.status !== 201) throw await failure(start);
  const made = (await start.json()) as {
    renderId: string;
    maskUpload: SignedUpload;
    frame: { width: number; height: number };
  };
  const mask = await (o.maskImage ?? canvasMaskImage)(o.strokes, made.frame);
  await uploadFile(made.maskUpload, mask, { contentType: 'image/png', fetchImpl: o.fetchImpl });
  const queued = await o.fetchImpl(
    `${o.base}/regenerate`,
    post({ mode: 'fix', step: 'queue', renderId: made.renderId }),
  );
  if (queued.status !== 202) throw await failure(queued);
  return made.renderId;
}

export async function runRegenerate(o: { base: string; fetchImpl: typeof fetch }): Promise<string> {
  const res = await o.fetchImpl(`${o.base}/regenerate`, post({ mode: 'regenerate' }));
  if (res.status !== 202) throw await failure(res);
  return ((await res.json()) as { renderId: string }).renderId;
}
