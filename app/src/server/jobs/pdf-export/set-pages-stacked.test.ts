// EZD-3085 (2.5D build spec "Every sheet carries": "Note on sheets with offset symbols: "Symbols at the same spot are
// offset, with a leader to the true location.""; AC-EZD-3085-1, -2; R7 the PDF prints what the preview draws): the
// permit set PDF's E-1 of the sample kitchen, whose west wall switch and receptacle share offset 79 3/4", prints the
// moved symbol's leader and the note once; A-1, which shows no device, prints no note. The database is a stub that
// answers every read with no rows (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import { STACKED_SYMBOLS_NOTE } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { buildSetPages } from './set-pages';
import type { PdfSheet } from './write-pdf';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}

const noteText = (page: PdfSheet) =>
  page.viewports
    .filter((v) => v.list.items.some((i) => i.objectId === 'ec-note'))
    .flatMap((v) => v.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])))
    .join(' ');

describe('EZD-3085 the PDF prints the stacked-symbols note on E-1 only', () => {
  it('AC-EZD-3085-2: E-1 prints the note once; A-1 does not', async () => {
    const set = await buildSetPages(stubDb(), {
      tenantId: id(90),
      projectId: id(91),
      objects: sampleKitchenModel(),
      scopeTrades: ['electrical'],
      kind: 'permit',
    });
    const e1 = set.pages.get('E-1')!;
    expect(e1.viewports.some((v) => (v.list.stackedSymbols?.length ?? 0) === 1)).toBe(true);
    const text = noteText(e1);
    expect(text.split(STACKED_SYMBOLS_NOTE).length - 1).toBe(1);
    const a1 = set.pages.get('A-1')!;
    expect(a1.viewports.some((v) => v.list.stackedSymbols !== undefined)).toBe(false);
    expect(noteText(a1)).not.toContain(STACKED_SYMBOLS_NOTE);
  });
});
