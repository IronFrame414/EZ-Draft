// EZD-2176 AC-EZD-2176-1, AC-EZD-2176-2 (09h Key "the full symbol and abbreviation library is held in the system; each set shows
// only the symbols and abbreviations used, updated as objects are added or removed ... every sheet or the cover only";
// S13 Validation "Key: only symbols and abbreviations actually used"; audit 2026-12-17 N3 "a keynote 'GFCI at island'
// lists GFCI once; removing the note removes the row; an abbreviation used nowhere is not listed"). Expected rows come
// from the fixture library below and the system list (@ezdraft/geometry SYSTEM_ABBREVIATIONS: AFF "Above finished
// floor", TYP "Typical", NTS "Not to scale").
import { CURRENT_SCHEMA_VERSION, type SheetAnnotation } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { Objects } from '../../editor/model/patches';
import { sheetKeyHeight, sheetKeyRows, sheetSymbolKey, symbolKeyHeight } from '../../lazy/sheets-screen/sheet-key';
import {
  abbreviationLibrary,
  annotationTexts,
  parseAbbreviations,
  usedAbbreviations,
  usesAbbreviation,
} from './sheet-abbreviations';
import type { SetNotes } from './sheet-set';

const COMPANY = [
  { name: 'GFCI', meaning: 'Ground-fault circuit interrupter' },
  { name: 'WP', meaning: 'Weatherproof' },
];
const GFCI = { name: 'GFCI', meaning: 'Ground-fault circuit interrupter' };
const TYP = { name: 'TYP', meaning: 'Typical' };
const AFF = { name: 'AFF', meaning: 'Above finished floor' };

const keynote = (id: number, sheet: string, text: string): SheetAnnotation => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  sheet,
  kind: 'keynote',
  at: { x: 1, y: 1 },
  number: id,
  text,
});
const textNote = (id: number, sheet: string, text: string): SheetAnnotation => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  sheet,
  kind: 'text',
  at: { x: 2, y: 2 },
  text,
});

describe('EZD-2176 which library abbreviations a text uses', () => {
  const library = abbreviationLibrary(COMPANY);

  it('a keynote "GFCI at island" lists GFCI once, with its meaning', () => {
    expect(usedAbbreviations(['GFCI at island', 'GFCI receptacle at sink'], library)).toEqual([GFCI]);
  });

  it('an abbreviation used nowhere is not listed', () => {
    const used = usedAbbreviations(['GFCI at island'], library);
    expect(used.map((a) => a.name)).not.toContain('WP');
    expect(used.map((a) => a.name)).not.toContain('NTS');
  });

  it('nothing used lists nothing', () => {
    expect(usedAbbreviations(['Verify all dimensions in the field'], library)).toEqual([]);
    expect(usedAbbreviations([], library)).toEqual([]);
  });

  it('matches whole words only, as written', () => {
    expect(usesAbbreviation('Outlet 18" AFF', 'AFF')).toBe(true);
    expect(usesAbbreviation('(TYP)', 'TYP')).toBe(true);
    expect(usesAbbreviation('AFFORDABLE finish', 'AFF')).toBe(false);
    expect(usesAbbreviation('TYP2', 'TYP')).toBe(false);
    expect(usesAbbreviation('new outlet', 'NEW')).toBe(false);
    // A name with punctuation is matched literally.
    expect(usesAbbreviation('Studs 16" O.C.', 'O.C.')).toBe(true);
    expect(usesAbbreviation('Studs 16" OxCx', 'O.C.')).toBe(false);
    // A name ending in punctuation may run straight into the next word.
    expect(usesAbbreviation('Receptacle W/GFCI', 'W/')).toBe(true);
    expect(usesAbbreviation('Receptacle W/GFCI', 'GFCI')).toBe(true);
    expect(usesAbbreviation('AW/ trim', 'W/')).toBe(false);
  });

  it('lists in name order, each once', () => {
    expect(usedAbbreviations(['TYP at GFCI', 'Outlet 12" AFF TYP'], library)).toEqual([AFF, GFCI, TYP]);
  });

  it('the library holds the system abbreviations and the company ones, one per name', () => {
    const lib = abbreviationLibrary([{ name: 'TYP', meaning: 'Typ.' }, ...COMPANY]);
    expect(lib.filter((a) => a.name === 'TYP')).toEqual([TYP]);
    expect(lib).toContainEqual(GFCI);
    expect(abbreviationLibrary()).toContainEqual(AFF);
  });

  it('reads the text notes, keynotes and callout labels of one sheet or the whole set', () => {
    const list: SheetAnnotation[] = [
      keynote(1, 'A1.0', 'GFCI at island'),
      textNote(2, 'A2.0', 'Remove wall TYP'),
      {
        id: '00000000-0000-4000-8000-000000000003',
        sheet: 'A1.0',
        kind: 'callout',
        at: { x: 3, y: 3 },
        callout: 'detail',
        label: '1',
        target: 'A5.0',
      },
    ];
    expect(annotationTexts(list, 'A1.0')).toEqual(['GFCI at island', '1']);
    expect(annotationTexts(list, null)).toEqual(['GFCI at island', 'Remove wall TYP', '1']);
  });

  it("parses the notes route's abbreviations", () => {
    expect(parseAbbreviations({ general: [], required: [], abbreviations: COMPANY })).toEqual(COMPANY);
    expect(parseAbbreviations({ general: [], required: [] })).toEqual([]);
    expect(parseAbbreviations(null)).toEqual([]);
  });
});

// AC-EZD-2176-3: these tests run in the gate's unit step.
describe('EZD-2176 the symbol key lists the abbreviations used (AC-EZD-2176-1, AC-EZD-2176-2)', () => {
  const FLOOR = '11111111-1111-4111-8111-111111111111';
  const objects: Objects = new Map([
    [FLOOR, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } }],
    [
      '00000000-0000-4000-8000-0000000000a1',
      {
        type: 'device',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: { geometry: { point: { x: 0, y: 0 } }, status: 'new', level: FLOOR, attributes: { kind: 'receptacle_duplex' } },
      },
    ],
  ]);
  const every = { kind: 'permit' as const, keyPlacement: 'every_sheet' as const };
  const cover = { kind: 'permit' as const, keyPlacement: 'cover_only' as const };

  it('a sheet whose keynote uses GFCI lists it under its symbols; removing the note removes the row', () => {
    const notes = [keynote(1, 'E1.0', 'GFCI at island'), keynote(2, 'E1.0', 'GFCI at sink')];
    const key = sheetSymbolKey(every, 'E1.0', objects, { abbreviations: COMPANY, annotations: notes });
    expect(key?.symbols.map((s) => s.id)).toEqual(['device.receptacle_duplex']);
    expect(key?.abbreviations).toEqual([GFCI]);
    // One symbol row, then the ABBREVIATIONS line and one row.
    expect(sheetKeyRows(key!)).toBe(3);
    expect(sheetKeyHeight(key!)).toBe(symbolKeyHeight(3));

    const without = sheetSymbolKey(every, 'E1.0', objects, { abbreviations: COMPANY, annotations: [] });
    expect(without?.abbreviations).toBeUndefined();
    expect(sheetKeyHeight(without!)).toBe(symbolKeyHeight(1));
  });

  it("a sheet lists only its own notes' abbreviations", () => {
    const notes = [keynote(1, 'E1.0', 'GFCI at island'), textNote(2, 'A1.0', 'Header TYP')];
    expect(sheetSymbolKey(every, 'A1.0', objects, { abbreviations: COMPANY, annotations: notes })?.abbreviations).toEqual([
      TYP,
    ]);
  });

  it('a sheet with no plan carries a key when its notes use an abbreviation, and none otherwise', () => {
    const notes = [textNote(1, 'A4.0', 'Cabinet base 34-1/2" AFF')];
    const key = sheetSymbolKey(every, 'A4.0', objects, { annotations: notes });
    expect(key).toEqual({ scope: 'sheet', symbols: [], abbreviations: [AFF] });
    expect(sheetSymbolKey(every, 'A4.0', objects, { annotations: [] })).toBeNull();
  });

  it("On cover only: A0.0 lists the abbreviations of the whole set and the cover's notes", () => {
    const notes = [keynote(1, 'E1.0', 'GFCI at island'), textNote(2, 'A1.0', 'Header TYP')];
    const setNotes: SetNotes = {
      general: [{ id: '00000000-0000-4000-8000-000000000901', text: 'Outlets 12" AFF', group: 'general' }],
      required: [],
    };
    const key = sheetSymbolKey(cover, 'A0.0', objects, { abbreviations: COMPANY, annotations: notes, notes: setNotes });
    expect(key?.scope).toBe('set');
    expect(key?.abbreviations).toEqual([AFF, GFCI, TYP]);
    expect(sheetSymbolKey(cover, 'E1.0', objects, { abbreviations: COMPANY, annotations: notes })).toBeNull();
  });

  it('a company abbreviation is listed only when the company library holds it', () => {
    const notes = [keynote(1, 'E1.0', 'GFCI at island')];
    expect(sheetSymbolKey(every, 'E1.0', objects, { annotations: notes })?.abbreviations).toBeUndefined();
  });
});
