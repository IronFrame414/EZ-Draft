// EZD-814 (AC-EZD-814-1 "A library detail copied into a job and edited leaves the library copy unchanged."; S10 Tab:
// Library "Copy is edited in place; the library version does not change."; vault/build/assumptions/EZD-814.md Settled
// "Library copy" (new detail with librarySourceId and the next project number; badge "Library copy"), "Save to company
// library" (without placement, underlay or extrusion)). Expected values are the Settled rows' and S10's.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DETAIL_SHEET,
  detailDataSchema,
  newDetailData,
  type DetailData,
} from '@ezdraft/geometry';
import { badgeKey, withKeynoteText, withNewKeynote } from '../../editor/details/detail-model';
import { copyOfLibraryDetail, libraryDataOf, parseLibraryData } from './detail-library';

const LIB = '11111111-1111-4111-8111-111111111111';

function libraryDetail(): DetailData {
  const d = newDetailData({
    number: 1,
    title: 'Shower curb',
    scale: '1-1/2',
    start: 'blank',
    layerId: '22222222-2222-4222-8222-222222222222',
    layerName: 'Layer 1',
  });
  return withKeynoteText(
    withNewKeynote(d, '33333333-3333-4333-8333-333333333333'),
    '33333333-3333-4333-8333-333333333333',
    'Slope pan 1/4" per foot',
  );
}

describe('EZD-814 library copy', () => {
  it('a copy is a new detail with the next number, the library link, start copy and the Library copy badge', () => {
    const source = libraryDetail();
    const copy = copyOfLibraryDetail({ libraryId: LIB, source, number: 7 });
    expect(copy.number).toBe(7);
    expect(copy.librarySourceId).toBe(LIB);
    expect(copy.start).toBe('copy');
    expect(copy.title).toBe('Shower curb');
    expect(copy.scale).toBe('1-1/2');
    expect(copy.keynotes.map((k) => k.text)).toEqual(['Slope pan 1/4" per foot']);
    expect(copy.placement).toBeNull();
    expect(copy.sheet).toBe(DEFAULT_DETAIL_SHEET);
    expect(badgeKey(copy)).toBe('office.detail.badge.library');
    expect(detailDataSchema.safeParse(copy).success).toBe(true);
  });

  it('the title and scale picked in New detail replace the library row’s', () => {
    const copy = copyOfLibraryDetail({
      libraryId: LIB,
      source: libraryDetail(),
      number: 2,
      title: 'Curb at hall bath',
      scale: '3',
    });
    expect([copy.title, copy.scale]).toEqual(['Curb at hall bath', '3']);
  });

  it('editing the copy leaves the library content unchanged (AC-EZD-814-1)', () => {
    const source = libraryDetail();
    const before = JSON.stringify(source);
    const copy = copyOfLibraryDetail({ libraryId: LIB, source, number: 3 });
    // An edit in place on the copy (even one that mutates nested objects) never reaches the source.
    copy.keynotes[0].text = 'Changed in the job';
    copy.layers[0].name = 'Renamed';
    const edited = withKeynoteText(copy, copy.keynotes[0].id, 'Edited again');
    expect(edited.keynotes[0].text).toBe('Edited again');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('a library row has no placement, underlay, extrusions or library link (Settled "Save to company library")', () => {
    const placed: DetailData = {
      ...libraryDetail(),
      number: 4,
      sheet: 'A5.1',
      librarySourceId: LIB,
      placement: { sheet: 'A5.1', position: { x: 1, y: 2 } },
      underlay: {
        sourceFileId: '44444444-4444-4444-8444-444444444444',
        page: 1,
        calibration: null,
      },
    };
    const row = libraryDataOf(placed);
    expect(row.placement).toBeNull();
    expect(row.underlay).toBeNull();
    expect(row.extrusions).toEqual([]);
    expect(row.librarySourceId).toBeNull();
    expect(row.sheet).toBe(DEFAULT_DETAIL_SHEET);
    expect(row.keynotes).toEqual(placed.keynotes);
    expect(placed.placement).not.toBeNull();
  });

  it('library content that is not a detail is refused', () => {
    expect(parseLibraryData({ title: 'Shower curb' })).toBeNull();
    expect(parseLibraryData(libraryDetail())).not.toBeNull();
  });
});
