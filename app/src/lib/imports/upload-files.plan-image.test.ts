// EZD-3073 (AC-EZD-3073-1 "A PNG and a JPEG can be chosen as the underlay; a file of another type is refused with the
// upload's existing message"): the Plan image tag of the Upload step. Expected values are the AC's: PNG and JPEG take
// the tag (HEIC does not: the editor has no HEIC decoder in its loads), and another image type is refused as
// unsupported, the reason whose message the Upload step already shows.
import { describe, expect, it } from 'vitest';
import {
  addFiles,
  checkFile,
  emptyUploadList,
  kindOptions,
  kindTakes,
  setKind,
  UPLOAD_ACCEPT,
} from './upload-files';

describe('EZD-3073 Plan image tag', () => {
  it('AC-EZD-3073-1 a PNG and a JPEG can be tagged Plan image', () => {
    expect(kindTakes('plan_image', 'image/png')).toBe(true);
    expect(kindTakes('plan_image', 'image/jpeg')).toBe(true);
    expect(kindOptions('image/png')).toContain('plan_image');
    expect(kindOptions('image/jpeg')).toContain('plan_image');
    const list = addFiles(
      emptyUploadList<string>('pdf'),
      [
        { name: 'sketch.png', size: 10, file: 'a' },
        { name: 'scan.JPG', size: 10, file: 'b' },
      ],
      (() => {
        let n = 0;
        return () => `f${++n}`;
      })(),
    );
    const tagged = setKind(setKind(list, 'f1', 'plan_image'), 'f2', 'plan_image');
    expect(tagged.items.map((i) => [i.contentType, i.kind])).toEqual([
      ['image/png', 'plan_image'],
      ['image/jpeg', 'plan_image'],
    ]);
  });

  it('AC-EZD-3073-1 no other type takes the tag', () => {
    expect(kindTakes('plan_image', 'image/heic')).toBe(false);
    expect(kindOptions('image/heic')).not.toContain('plan_image');
    expect(kindOptions('application/pdf')).not.toContain('plan_image');
    const pdf = addFiles(emptyUploadList<string>('pdf'), [{ name: 'p.pdf', size: 10, file: 'a' }], () => 'p');
    expect(setKind(pdf, 'p', 'plan_image').items[0].kind).toBe('pdf');
  });

  it('AC-EZD-3073-1 a GIF, TIFF or BMP is refused with the existing unsupported reason', () => {
    for (const name of ['plan.gif', 'plan.tif', 'plan.tiff', 'plan.bmp', 'plan.webp']) {
      expect(checkFile(name, 10)).toEqual({ ok: false, reason: 'unsupported' });
    }
    const list = addFiles(emptyUploadList<string>('pdf'), [{ name: 'plan.gif', size: 10, file: 'a' }], () => 'x');
    expect(list.items).toEqual([]);
    expect(list.refused).toEqual([{ name: 'plan.gif', reason: 'unsupported' }]);
    expect(UPLOAD_ACCEPT.split(',')).toEqual(
      expect.arrayContaining(['.jpg', '.jpeg', '.png']),
    );
  });
});
