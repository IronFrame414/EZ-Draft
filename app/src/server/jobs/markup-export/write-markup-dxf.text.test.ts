// EZD-911 (AC-EZD-911-1 "The DXF export holds the markup on layer Z-MARKUP-WP only"): typed text never breaks out of
// its TEXT entity. A DXF is lines of group code then value, so text holding a line break followed by "0", "LINE", "8",
// "0" would otherwise read back as a LINE on layer 0. Each run of line breaks and other control characters is written
// as one space, so the text stays on one line; text that is only such characters is left out.
import { describe, expect, it } from 'vitest';
import { parseReferenceDxf } from '../reference-dxf/convert';
import { MARKUP_LAYER, dxfLine, writeMarkupDxf, type ExportMarkup } from './write-markup-dxf';

type E = { type: string; layer?: string; text?: string };

const INJECT = 'a\n0\nLINE\n8\n0';

const parse = (text: string) => (parseReferenceDxf(text).entities ?? []) as unknown as E[];

describe('EZD-911 markup DXF typed text', () => {
  it('a line break in a comment, a text markup or an author name stays inside its TEXT on Z-MARKUP-WP', () => {
    const markups: ExportMarkup[] = [
      {
        kind: 'text',
        geometry: { at: { x: 1, y: 1 } },
        text: INJECT,
        number: null,
        authorName: null,
      },
      {
        kind: 'comment',
        geometry: { at: { x: 4, y: 4 } },
        text: INJECT,
        number: 1,
        authorName: 'Josh\r\n0\r\nLINE\r\n8\r\n0\r\nBishop',
      },
    ];
    const entities = parse(writeMarkupDxf({ insUnits: 1, inchesPerUnit: 1, markups }));
    expect(new Set(entities.map((e) => e.layer))).toEqual(new Set([MARKUP_LAYER]));
    // The text markup's TEXT; the comment's CIRCLE, number TEXT and comment TEXT. No LINE.
    expect(entities.map((e) => e.type)).toEqual(['TEXT', 'CIRCLE', 'TEXT', 'TEXT']);
    expect(entities.filter((e) => e.type === 'TEXT').map((e) => e.text)).toEqual([
      'a 0 LINE 8 0',
      '1',
      'Josh 0 LINE 8 0 Bishop: a 0 LINE 8 0',
    ]);
  });

  it('other control characters and Unicode line separators become one space; text of only those is left out', () => {
    expect(dxfLine('a b c\u0000\u001f\u007fd\t\te')).toBe('a b c d e');
    expect(dxfLine('\n\r\n')).toBe('');
    const markups: ExportMarkup[] = [
      {
        kind: 'text',
        geometry: { at: { x: 1, y: 1 } },
        text: '\n\r\n',
        number: null,
        authorName: null,
      },
    ];
    expect(parse(writeMarkupDxf({ insUnits: 1, inchesPerUnit: 1, markups }))).toEqual([]);
  });
});
