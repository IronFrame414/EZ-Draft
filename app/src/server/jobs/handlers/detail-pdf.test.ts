// EZD-815 (AC-EZD-815-1; vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The EZD-715 job writes it
// from the same drawing list as the preview ... 11x17 is 1224 × 792 pt"): the detail PDF run of the export job, with a
// stub database (the run reads the project's address and its objects, then writes one file to the exports bucket).
// Expected values: 11x17 is 17 × 72 by 11 × 72 = 1224 × 792 pt (AC); the file name is the wording row of
// vault/build/assumptions/EZD-815.md ("{address} Detail {n} {page}.pdf").
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CURRENT_SCHEMA_VERSION, newDetailData, type StoredObject } from '@ezdraft/geometry';
import { getHandlers } from '../handlers';
import { detailFileName, writeDetailFile } from './detail-pdf';

const T = '00000000-0000-4000-8000-0000000000a1';
const P = '00000000-0000-4000-8000-0000000000a2';
const J = '00000000-0000-4000-8000-0000000000a3';
const D1 = '00000000-0000-4000-8000-0000000000d1';
const D2 = '00000000-0000-4000-8000-0000000000d2';
const L = '00000000-0000-4000-8000-0000000000aa';
const S = '00000000-0000-4000-8000-0000000000bb';

function detailObject(id: string, number: number): StoredObject {
  const d = newDetailData({
    number,
    title: 'Floating shelf',
    scale: '1-1/2',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });
  return {
    id,
    type: 'detail',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      ...d,
      shapes: [
        { id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 24, y: 12 } },
      ],
    },
  };
}

// The stub: the project row and the exports bucket's uploads.
function stubDb(address = '336 Golfview Rd') {
  const uploads: { bucket: string; path: string; bytes: Uint8Array }[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: { address }, error: null }),
  };
  const db = {
    from: () => query,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          uploads.push({ bucket, path, bytes });
          return { error: null };
        },
      }),
    },
  };
  return { db: db as never, uploads };
}

const dir = `${T}/${P}/${J}`;

describe('EZD-815 detail PDF job run', () => {
  it('the export job takes { detail: { detailId, page } } with page 24x36, 11x17 or phone', () => {
    const payload = getHandlers().export!.payload;
    for (const page of ['24x36', '11x17', 'phone'])
      expect(payload.safeParse({ detail: { detailId: D1, page } }).success).toBe(true);
    expect(payload.safeParse({ detail: { detailId: D1, page: 'letter' } }).success).toBe(false);
    expect(payload.safeParse({ detail: { detailId: 'nope', page: '11x17' } }).success).toBe(false);
    expect(payload.safeParse({ detail: { detailId: D1, page: '11x17', extra: 1 } }).success).toBe(
      false,
    );
  });

  it('AC-EZD-815-1 writes one 11x17 page of 1224 × 792 pt to the job folder, named for the address and detail', async () => {
    const { db, uploads } = stubDb();
    const file = await writeDetailFile(
      db,
      { tenantId: T, projectId: P, dir, detailId: D2.toUpperCase(), page: '11x17' },
      { readObjects: async () => [detailObject(D1, 1), detailObject(D2, 2)] },
    );
    expect(file).toEqual({
      name: '336 Golfview Rd Detail 2 11x17.pdf',
      key: 'detail',
      sheets: ['A5.0'],
      bucket: 'exports',
      path: `${dir}/detail.pdf`,
    });
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.bucket).toBe('exports');
    expect(uploads[0]!.path).toBe(`${dir}/detail.pdf`);
    const pdf = await getDocument({
      data: uploads[0]!.bytes,
      disableFontFace: true,
      useSystemFonts: false,
    }).promise;
    expect(pdf.numPages).toBe(1);
    expect((await pdf.getPage(1)).view).toEqual([0, 0, 1224, 792]);
  });

  it('a detail that is not in the project fails without retry', async () => {
    const { db, uploads } = stubDb();
    await expect(
      writeDetailFile(
        db,
        { tenantId: T, projectId: P, dir, detailId: D2, page: '24x36' },
        {
          readObjects: async () => [detailObject(D1, 1)],
        },
      ),
    ).rejects.toMatchObject({ code: 'detail_not_found', retry: false });
    expect(uploads).toHaveLength(0);
  });

  it('file names: the page word, and a slash in the address becomes "-"', () => {
    expect(detailFileName('336 Golfview Rd', 3, '24x36')).toBe(
      '336 Golfview Rd Detail 3 24x36.pdf',
    );
    expect(detailFileName(' 12/14 Elm St ', 1, 'phone')).toBe('12-14 Elm St Detail 1 Phone.pdf');
  });
});
