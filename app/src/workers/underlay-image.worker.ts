// EZD-812 (vault/build/assumptions/EZD-812.md Settled "Underlay file and scale": a photo "read by signature and
// decoded as EZD-5603b does"): a detail underlay photo, decoded off the main thread as the assistant photo is
// (assistant-photo.worker.ts): native decode with the image's orientation first; the HEIC decoder (heic-to, Q-0660) is
// loaded only when a HEIC photo fails the native decode. The long side is kept to UNDERLAY_IMAGE_MAX_PX on a white
// fill and the image is encoded as JPEG (a kind the `photo` source file takes). Every throw is { ok: false }.

/** The longest side of a prepared underlay image (the PDF underlay's, EZD-304 UNDERLAY_MAX_PX). */
export const UNDERLAY_IMAGE_MAX_PX = 4096;

/** The size that fits `width` x `height` inside UNDERLAY_IMAGE_MAX_PX on its longest side (never enlarged). */
export function preparedSize(width: number, height: number): { width: number; height: number } {
  const s = Math.min(1, UNDERLAY_IMAGE_MAX_PX / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * s)),
    height: Math.max(1, Math.round(height * s)),
  };
}

export type UnderlayImageJob = { file: Blob; kind: 'jpeg' | 'png' | 'webp' | 'heic' };
export type UnderlayImageResult =
  { ok: true; jpeg: Blob; width: number; height: number } | { ok: false };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<UnderlayImageJob>) => void) | null;
  postMessage(m: UnderlayImageResult): void;
};

async function decode(file: Blob, kind: UnderlayImageJob['kind']): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    if (kind !== 'heic') throw e;
    const { heicTo } = await import('heic-to/next');
    return heicTo({ blob: file, type: 'bitmap' });
  }
}

async function prepare(job: UnderlayImageJob): Promise<UnderlayImageResult> {
  const bitmap = await decode(job.file, job.kind);
  const { width, height } = preparedSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    bitmap.close();
    return { ok: false };
  }
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  return { ok: true, jpeg, width, height };
}

scope.onmessage = (e) => {
  prepare(e.data).then(
    (result) => scope.postMessage(result),
    () => scope.postMessage({ ok: false }),
  );
};
