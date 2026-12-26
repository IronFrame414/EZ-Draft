// EZD-1104b (Settled "Loop"): the stub runner returns the committed small PNG and reports runner `stub`, all three
// tiers and no GPU. The server never routes production renders to a stub runner (EZD-1104a). EZD-3139: it takes a
// job folder and reads nothing from it.
import { readFile } from 'node:fs/promises';
import { RENDER_TIERS, type Runner } from './runner.ts';

export const STUB_IMAGE_URL = new URL('./fixtures/test-image.png', import.meta.url);

export function createStubRunner(): Runner {
  return {
    name: 'stub',
    tiers: RENDER_TIERS,
    gpu: null,
    async run() {
      return { bytes: new Uint8Array(await readFile(STUB_IMAGE_URL)), contentType: 'image/png' };
    },
  };
}
