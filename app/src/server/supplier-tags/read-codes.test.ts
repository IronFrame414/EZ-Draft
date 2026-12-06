// EZD-918 (S12 Controls Tool: Read codes; Decisions 3; Q-0637 photo row "long edge at most 1,568 px"; S12 Data shown
// "resolution (2400 x 2400)"; CLAUDE.md rule 5; vault/build/assumptions/EZD-918.md Settled "Where suggested tags live
// until Confirm", "Image shrink in the job", "Numbers for tests" "A recorded stub returns 3 suggestions for the fixture
// PNG"): the supplier.read_codes purpose in stub mode. The stub reply is the recording's (recordings/read-codes.ts):
// SB36 line 7, B21 line 4, W3030 line 11 of the fixture order report. No live model is called.
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { readCodesRecording } from '../ai/test-harness/recordings/read-codes';
import { clearStubRecordings, lastStubRequests, setStubRecording } from '../ai/test-harness/stub';
import { getAiPurposes } from '../jobs/ai-purposes';
import { JobError } from '../jobs/errors';
import {
  readCodesPurpose,
  setReadCodesImageReader,
  shrinkRendering,
  suggestionsOf,
  type ReadCodesInput,
} from '../jobs/ai-purposes/read-codes';

const LINES = [
  { lineNo: 4, code: 'B21' },
  { lineNo: 7, code: 'SB36' },
  { lineNo: 11, code: 'W3030' },
];
const input: ReadCodesInput = {
  sourceFileId: '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77',
  image: { bucket: 'sources', path: 't/p/8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77' },
  lines: LINES,
};

// A 2400 x 2400 rendering, the S12 resolution.
const rendering = () =>
  sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#e8e2d6' } }).png().toBuffer();

afterEach(() => {
  setReadCodesImageReader(null);
  clearStubRecordings();
});

describe('EZD-918 Read codes purpose', () => {
  it('is registered for production too', () => {
    const before = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'production';
    try {
      expect(Object.keys(getAiPurposes())).toContain('supplier.read_codes');
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = before;
    }
  });

  it('the stub answers 3 suggestions with their codes, points and order lines', async () => {
    const png = await rendering();
    setReadCodesImageReader(async () => new Uint8Array(png));
    const out = await readCodesPurpose.run(makeAiTestContext(), input);
    expect(out).toEqual({
      suggestions: [
        { x: 0.44, y: 0.52, code: 'SB36', orderLineNo: 7, confidence: 92 },
        { x: 0.8, y: 0.55, code: 'B21', orderLineNo: 4, confidence: 81 },
        { x: 0.3, y: 0.24, code: 'W3030', orderLineNo: 11, confidence: 77 },
      ],
    });
    expect(readCodesPurpose.output.safeParse(out).success).toBe(true);
    const sent = JSON.stringify(lastStubRequests('anthropic'));
    // The image goes as a JPEG; the order lines go as text.
    expect(sent).toContain('image/jpeg');
    expect(sent).toContain('7 | SB36');
  });

  it('shrinks a 2400 x 2400 rendering to a JPEG of long edge 1,568 px', async () => {
    const jpeg = await shrinkRendering(new Uint8Array(await rendering()));
    expect(jpeg).not.toBeNull();
    const meta = await sharp(jpeg!).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1568, 1568]);
    const wide = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const m2 = await sharp((await shrinkRendering(new Uint8Array(wide)))!).metadata();
    expect([m2.width, m2.height]).toEqual([1568, 784]);
    // A small image is not enlarged.
    const small = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const m3 = await sharp((await shrinkRendering(new Uint8Array(small)))!).metadata();
    expect([m3.width, m3.height]).toEqual([800, 600]);
  });

  it('a missing or unreadable image fails the job without a model call', async () => {
    for (const bytes of [null, new Uint8Array(0), new Uint8Array([1, 2, 3, 4])]) {
      setReadCodesImageReader(async () => bytes);
      await expect(readCodesPurpose.run(makeAiTestContext(), input)).rejects.toBeInstanceOf(JobError);
    }
    expect(lastStubRequests('anthropic')).toEqual([]);
  });

  it('drops points outside the image and unusable codes; a line number only stands with its own code', () => {
    const out = suggestionsOf(
      {
        tags: [
          { x: 1.2, y: 0.5, code: 'B15', lineNo: 1, confidence: 0.9 },
          { x: 0.5, y: -0.1, code: 'B15', lineNo: 1, confidence: 0.9 },
          { x: 0.5, y: 0.5, code: '  ', lineNo: 1, confidence: 0.9 },
          { x: 0.5, y: 0.5, code: 42, lineNo: 1, confidence: 0.9 },
          { x: 0.2, y: 0.3, code: 'sb36', lineNo: 4, confidence: 0.5 },
          { x: '0.6', y: '0.4', code: 'B21', lineNo: '4', confidence: null },
          { x: 0.6, y: 0.4, code: 'B21', lineNo: 4, confidence: 1 },
        ],
      },
      LINES,
    );
    expect(out).toEqual([
      // Line 4 is B21, not SB36: no order line.
      { x: 0.2, y: 0.3, code: 'SB36', orderLineNo: null, confidence: 50 },
      { x: 0.6, y: 0.4, code: 'B21', orderLineNo: 4, confidence: 0 },
    ]);
  });

  it('a reply with no tags answers no suggestions', async () => {
    setReadCodesImageReader(async () => new Uint8Array(await rendering()));
    setStubRecording('anthropic', 'supplier.read_codes', readCodesRecording({ tags: [] }));
    expect(await readCodesPurpose.run(makeAiTestContext(), input)).toEqual({ suggestions: [] });
  });

  it('takes only a sources bucket image with at most 300 lines', () => {
    expect(readCodesPurpose.input.safeParse(input).success).toBe(true);
    expect(
      readCodesPurpose.input.safeParse({ ...input, image: { bucket: 'exports', path: input.image.path } }).success,
    ).toBe(false);
    const many = Array.from({ length: 301 }, (_, i) => ({ lineNo: i + 1, code: 'B15' }));
    expect(readCodesPurpose.input.safeParse({ ...input, lines: many }).success).toBe(false);
  });

  it('is safe to run twice: it writes nothing', async () => {
    const png = await rendering();
    setReadCodesImageReader(async () => new Uint8Array(png));
    await expectSafeToRunTwice('ai_read', { payload: { purpose: 'supplier.read_codes', input } });
  });
});
