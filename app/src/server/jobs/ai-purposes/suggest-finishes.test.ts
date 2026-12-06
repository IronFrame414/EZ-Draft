// EZD-920 (S12 Controls "Suggested catalog matches"; vault/build/assumptions/EZD-920.md Settled "What is suggested":
// "Output: up to 3 item ids per kind with confidence; ids not in the input are dropped. With no items in a kind, that
// kind shows No catalog matches", "Numbers for tests": "Stub recording with 2 door-style and 1 counter suggestion";
// CLAUDE.md rule 5): the supplier.suggest_finishes purpose in stub mode. No live model is called.
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../../test-harness/ai/context';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { clearStubRecordings, lastStubRequests } from '../../ai/test-harness/stub';
import { JobError } from '../errors';
import { getAiPurposes } from './index';
import {
  catalogLines,
  setSuggestFinishesImageReader,
  suggestFinishesPurpose,
  suggestionsOf,
  type FinishCandidate,
  type SuggestFinishesInput,
} from './suggest-finishes';

const id = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ITEMS: FinishCandidate[] = [
  { id: id(1), category: 'cabinets', name: 'B15 Avalon base', brand: 'Test', finish: 'White', line: 'Avalon' },
  { id: id(2), category: 'cabinets', name: 'B15 Shaker base', brand: null, finish: 'Dove', line: 'Shaker' },
  { id: id(3), category: 'countertops', name: 'Quartz Calacatta', brand: null, finish: 'Honed', line: null },
  { id: id(4), category: 'hardware', name: 'Bar pull 5"', brand: null, finish: 'Brushed nickel', line: null },
];
const input: SuggestFinishesInput = {
  sourceFileId: '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77',
  image: { bucket: 'sources', path: 't/p/8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77' },
  items: ITEMS,
};

const rendering = () =>
  sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#e8e2d6' } }).png().toBuffer();

afterEach(() => {
  setSuggestFinishesImageReader(null);
  clearStubRecordings();
});

describe('EZD-920 Suggested finishes purpose', () => {
  it('is registered for production too', () => {
    const before = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'production';
    try {
      expect(Object.keys(getAiPurposes())).toContain('supplier.suggest_finishes');
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = before;
    }
  });

  it('the stub answers 2 door styles and 1 counter, by catalog item id', async () => {
    const png = await rendering();
    setSuggestFinishesImageReader(async () => new Uint8Array(png));
    const out = await suggestFinishesPurpose.run(makeAiTestContext(), input);
    expect(out).toEqual({
      door_style: [
        { itemId: id(1), confidence: 86 },
        { itemId: id(2), confidence: 41 },
      ],
      color: [],
      counter: [{ itemId: id(3), confidence: 72 }],
      hardware: [],
    });
    expect(suggestFinishesPurpose.output.safeParse(out).success).toBe(true);
    const sent = JSON.stringify(lastStubRequests('anthropic'));
    expect(sent).toContain('image/jpeg');
    expect(sent).toContain('k1 | B15 Avalon base | Test | Avalon | White');
    expect(sent).toContain('t1 | Quartz Calacatta');
    expect(sent).toContain('h1 | Bar pull 5');
    // The ids stay on the server: the prompt names refs only.
    expect(sent).not.toContain(id(1));
  });

  it('with no catalog items nothing is asked and every kind is empty', async () => {
    const out = await suggestFinishesPurpose.run(makeAiTestContext(), { ...input, items: [] });
    expect(out).toEqual({ door_style: [], color: [], counter: [], hardware: [] });
    expect(lastStubRequests('anthropic')).toEqual([]);
  });

  it('a missing or unreadable image fails the job without a model call', async () => {
    for (const bytes of [null, new Uint8Array(0), new Uint8Array([1, 2, 3, 4])]) {
      setSuggestFinishesImageReader(async () => bytes);
      await expect(suggestFinishesPurpose.run(makeAiTestContext(), input)).rejects.toBeInstanceOf(JobError);
    }
    expect(lastStubRequests('anthropic')).toEqual([]);
  });

  it('drops refs not in the input or of another category, repeats and anything past 3 per kind', () => {
    const many: FinishCandidate[] = [1, 2, 3, 4, 5].map((n) => ({
      id: id(10 + n),
      category: 'cabinets',
      name: `Line ${n}`,
      brand: null,
      finish: null,
      line: `Line ${n}`,
    }));
    const out = suggestionsOf(
      {
        door_style: [
          { ref: 'k9', confidence: 0.9 },
          { ref: 't1', confidence: 0.9 },
          { ref: 'K2', confidence: 2 },
          { ref: 'k2', confidence: 0.5 },
          { ref: 'k1', confidence: -1 },
          { ref: 'k3', confidence: '0.4' },
          { ref: 'k4', confidence: 0.4 },
        ],
        color: null,
        counter: [{ ref: 'k1', confidence: 0.9 }],
        hardware: [{ ref: 42, confidence: 0.9 }],
      },
      many,
    );
    expect(out).toEqual({
      door_style: [
        { itemId: id(12), confidence: 100 },
        { itemId: id(11), confidence: 0 },
        { itemId: id(13), confidence: 0 },
      ],
      color: [],
      counter: [],
      hardware: [],
    });
  });

  it('a field with the column mark or a line break cannot break the catalog table', () => {
    const lines = catalogLines([{ ...ITEMS[0]!, name: 'Odd | name\nnext' }]);
    expect(lines).toBe('k1 | Odd   name next | Test | Avalon | White');
  });

  it('takes only a sources bucket image with at most 30 candidates per category', () => {
    expect(suggestFinishesPurpose.input.safeParse(input).success).toBe(true);
    expect(
      suggestFinishesPurpose.input.safeParse({ ...input, image: { bucket: 'exports', path: input.image.path } }).success,
    ).toBe(false);
    const many = Array.from({ length: 91 }, (_, i) => ({ ...ITEMS[0]!, id: id(100 + i) }));
    expect(suggestFinishesPurpose.input.safeParse({ ...input, items: many }).success).toBe(false);
  });

  it('is safe to run twice: it writes nothing', async () => {
    const png = await rendering();
    setSuggestFinishesImageReader(async () => new Uint8Array(png));
    await expectSafeToRunTwice('ai_read', { payload: { purpose: 'supplier.suggest_finishes', input } });
  });
});
