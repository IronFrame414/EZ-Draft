// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-1): a scan drawn to scale is measured in the stored image's
// own pixels, the ones its scale is set in, so a scan over the model's image limit (1,568 px on the long edge, about
// 1.15 megapixels) is sent shrunk by the read itself and the corners come back scaled up by the same factor. Expected
// numbers by hand: a 3136 x 1000 image halves to 1568 x 500 (0.784 megapixels, within the limit), so a corner the
// model reads at x 340 is x 680 in the stored image; the 240 pixels between x 100 and x 340 are 480 stored pixels,
// 120 in. at 4 pixels per inch. A 1000 x 800 image is sent as it is. Stub mode (CLAUDE.md rule 5).
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeAiTestContext } from '../../../../test-harness/ai/context';
import { clearStubRecordings, lastStubRequests, setStubRecording } from '../../ai/test-harness/stub';
import { setSketchImageReader, sketchReadPurpose, sketchSendSize } from './sketch-read';
import { sketchRecording } from './sketch-read-recording';

vi.mock('../db', () => ({
  createJobsDbClient: () => {
    throw new Error('EZD-3154: the sketch read must not open a database client in this test');
  },
}));

const TENANT = 'f3a1d6a4-1c55-4f2e-8a64-6b7a3b0b9c21';
const PROJECT = 'a7d2e1f0-5b3c-4d8e-9f10-2a3b4c5d6e7f';
const FILE = '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77';
const image = { bucket: 'sources' as const, path: `${TENANT}/${PROJECT}/${FILE}` };

const png = async (width: number, height: number) =>
  new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#ffffff' } })
      .png()
      .toBuffer(),
  );

const REPLY = {
  corners: [
    { id: 'a', x: 100, y: 50 },
    { id: 'b', x: 340, y: 50 },
  ],
  walls: [{ id: 'w', from: 'a', to: 'b' }],
  openings: [],
  dimensions: [],
};

afterEach(() => {
  setSketchImageReader(null);
  clearStubRecordings();
});

describe('EZD-3154 the sketch read in the stored image pixels', () => {
  it('the size sent: unchanged within the limit, else shrunk to fit keeping its shape', () => {
    expect(sketchSendSize(1000, 800)).toEqual({ width: 1000, height: 800 });
    expect(sketchSendSize(3136, 1000)).toEqual({ width: 1568, height: 500 });
  });

  it('a 3136 x 1000 scan is sent 1568 x 500 and its corners come back in stored pixels', async () => {
    setStubRecording('anthropic', 'layout.read_sketch', sketchRecording(REPLY));
    const bytes = await png(3136, 1000);
    setSketchImageReader(async () => bytes);
    const out = await sketchReadPurpose.run(makeAiTestContext(), { image });
    if (out.status !== 'read') throw new Error('read');
    expect(out.corners).toEqual([
      { id: 'a', x: 200, y: 100 },
      { id: 'b', x: 680, y: 100 },
    ]);
    // 480 stored pixels at 4 pixels per inch.
    expect((out.corners[1]!.x - out.corners[0]!.x) / 4).toBe(120);
    const sent = JSON.parse(lastStubRequests('anthropic')[0]!.bodyText ?? '{}') as {
      messages: { content: { type: string; source?: { media_type: string; data: string } }[] }[];
    };
    const img = sent.messages[0]!.content.find((c) => c.type === 'image')!.source!;
    expect(img.media_type).toBe('image/jpeg');
    const meta = await sharp(Buffer.from(img.data, 'base64')).metadata();
    expect([meta.width, meta.height]).toEqual([1568, 500]);
  });

  it('a scan within the limit is sent as it is, corners unchanged', async () => {
    setStubRecording('anthropic', 'layout.read_sketch', sketchRecording(REPLY));
    const bytes = await png(1000, 800);
    setSketchImageReader(async () => bytes);
    const out = await sketchReadPurpose.run(makeAiTestContext(), { image });
    if (out.status !== 'read') throw new Error('read');
    expect(out.corners.map((c) => c.x)).toEqual([100, 340]);
    expect(JSON.stringify(lastStubRequests('anthropic'))).toContain('image/png');
  });
});
