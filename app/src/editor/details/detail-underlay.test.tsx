// EZD-812 (AC-EZD-812-1 "A new detail opens with the photo or PDF as an underlay to trace over."; S10 Entry points
// "photo or PDF underlay"; S10 Decision 10; vault/build/assumptions/EZD-812.md Settled "Underlay file and scale").
// Expected values: the S01 set-scale rule (real length = clicked distance x typed length / clicked distance, so one
// image pixel is typed length / clicked pixels), the 100% zoom rule (96 CSS px per paper inch, Q-0664: at 1 1/2" =
// 1'-0" one model inch is 96 x 1.5 / 12 = 12 px; the uncalibrated size, at every scale), the PDF file header "%PDF-" (ISO 32000-1 7.5.2), the PNG and JPEG
// signatures, and the Settled row (kind photo; underlay {sourceFileId, page, calibration}; never prints; an eye in
// Layers hides it).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fileRefs, newDetailData, parseStoredObject, type DetailData } from '@ezdraft/geometry';
import { sniffPhotoKind } from '../../lib/assistant/photo-rules';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { textOf } from '../../../test-harness/projects-markup';
import { createDetail, NEW_DETAIL_STARTS } from './detail-model';
import { detailCanvasItems } from './detail-render';
import {
  calibrationOfImage,
  inchesPerPx,
  underlayCorners,
  underlayKindOf,
  withUnderlay,
} from './detail-underlay';
import { DetailLeftPanel } from './DetailLeftPanel';
import { NewDetailDialog } from './NewDetailDialog';

const D = '11111111-1111-4111-8111-111111111111';
const L = '22222222-2222-4222-8222-222222222222';
const F = '44444444-4444-4444-8444-444444444444';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const blank = (): DetailData =>
  newDetailData({
    number: 1,
    title: 'Range hood soffit',
    scale: '1-1/2',
    start: 'underlay',
    layerId: L,
    layerName: 'Layer 1',
  });

describe('EZD-812 underlay placement', () => {
  it('a calibrated image is typed length / clicked pixels inches per pixel, centred on the detail origin', () => {
    // 200 px between the points, typed 24": 0.12" per pixel; a 400 x 300 image is 48" x 36".
    const cal = { a: { x: 100, y: 100 }, b: { x: 300, y: 100 }, length: 24 };
    expect(inchesPerPx(cal)).toBeCloseTo(0.12, 12);
    const c = underlayCorners(cal, { width: 400, height: 300 });
    const want = [
      { x: -24, y: 18 },
      { x: 24, y: 18 },
      { x: 24, y: -18 },
      { x: -24, y: -18 },
    ];
    c.forEach((p, i) => {
      expect(p.x).toBeCloseTo(want[i]!.x, 9);
      expect(p.y).toBeCloseTo(want[i]!.y, 9);
    });
    // The scale is the same along any direction: 3-4-5 pixels, 10" typed, is 2" per pixel.
    expect(inchesPerPx({ a: { x: 0, y: 0 }, b: { x: 3, y: 4 }, length: 10 })).toBe(2);
  });

  it('with the set-scale step skipped, one image pixel is one screen pixel at 1 1/2" 100% zoom, for any scale', () => {
    // 1 1/2" = 1'-0": 12 px per model inch at 100%, so a 1200 x 600 image is 100" x 50". The detail's scale may change
    // later (S10 Decision 1); the image keeps its size in inches so it stays under what was traced.
    expect(inchesPerPx(null)).toBeCloseTo(1 / 12, 12);
    expect(underlayCorners(null, { width: 1200, height: 600 })[0]).toEqual({ x: -50, y: 25 });
  });

  it("the set-scale step's answer (image pixels) is kept as the detail schema's calibration", () => {
    expect(calibrationOfImage({ page: 1, a: [10, 20], b: [310, 20], lengthIn: 144 })).toEqual({
      a: { x: 10, y: 20 },
      b: { x: 310, y: 20 },
      length: 144,
    });
  });

  it('a picked file is read by its first bytes: PDF, the photo kinds, else refused', () => {
    const bytes = (...b: number[]) => Uint8Array.from(b);
    const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
    expect(underlayKindOf(ascii('%PDF-1.7\n'), sniffPhotoKind)).toBe('pdf');
    expect(
      underlayKindOf(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), sniffPhotoKind),
    ).toBe('png');
    expect(underlayKindOf(bytes(0xff, 0xd8, 0xff, 0xe0), sniffPhotoKind)).toBe('jpeg');
    expect(underlayKindOf(ascii('PK\u0003\u0004 not a photo'), sniffPhotoKind)).toBeNull();
    expect(underlayKindOf(ascii('%PD'), sniffPhotoKind)).toBeNull();
  });
});

describe('EZD-812 Underlay start', () => {
  it('New detail offers Underlay after Blank and Parts (Decision 10 order)', () => {
    expect(NEW_DETAIL_STARTS).toEqual(['blank', 'parts', 'underlay', 'copy']);
    const html = render(
      <NewDetailDialog scales={['1-1/2']} onCreate={() => {}} onCancel={() => {}} />,
    );
    expect(textOf(html)).toContain('Underlay');
  });

  it('the new detail keeps its underlay: a photo source file, page 1 and the calibration, in one edit', () => {
    const calibration = { a: { x: 0, y: 0 }, b: { x: 960, y: 0 }, length: 144 };
    const change = createDetail({
      id: D,
      number: 1,
      title: 'Range hood soffit',
      scale: '1-1/2',
      start: 'underlay',
      layerId: L,
      layerName: 'Layer 1',
      underlay: { sourceFileId: F, page: 1, calibration },
    });
    expect(change).not.toBeNull();
    const parsed = parseStoredObject({
      id: D,
      type: 'detail',
      schema_version: change!.value!.schemaVersion,
      data: change!.value!.data,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.object.type !== 'detail') return;
    expect(parsed.object.data.start).toBe('underlay');
    expect(parsed.object.data.underlay).toEqual({ sourceFileId: F, page: 1, calibration });
    // The save check reads the file reference: a photo (the kind the Underlay start sends) is one it takes.
    expect(fileRefs(parsed.object)).toEqual([{ fileId: F, kinds: ['photo', 'image', 'pdf'] }]);
  });

  it('the underlay never joins the drawing list that prints', () => {
    const d = blank();
    const shown = new Set([L]);
    const withIt = withUnderlay(d, F, { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, length: 12 });
    expect(withIt.underlay?.sourceFileId).toBe(F);
    expect(detailCanvasItems(withIt, shown)).toEqual(detailCanvasItems(d, shown));
  });
});

describe('EZD-812 Layers: the underlay eye', () => {
  const tab = (d: DetailData, shown?: boolean) =>
    render(
      <DetailLeftPanel
        tab="layers"
        onTab={() => {}}
        detail={d}
        details={[]}
        library={[]}
        currentId={null}
        onOpen={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'wood', libraryHatchId: null }}
        onHatch={() => {}}
        {...(shown === undefined ? {} : { underlayShown: shown, onUnderlayShown: () => {} })}
      />,
    );
  const eye = (html: string) =>
    html.match(/<input[^>]*aria-label="Show underlay"[^>]*>/)?.[0] ?? null;

  it('a detail with an underlay lists it with an eye, shown at first; view only can still hide it', () => {
    const d = withUnderlay(blank(), F, null);
    const html = tab(d);
    expect(textOf(html)).toContain('Underlay');
    const input = eye(html);
    expect(input).not.toBeNull();
    expect(input).toContain('checked');
    expect(input).not.toContain('disabled');
  });

  it('hidden, its eye is off', () => {
    const input = eye(tab(withUnderlay(blank(), F, null), false));
    expect(input).not.toBeNull();
    expect(input).not.toContain('checked');
  });

  it('a detail with no underlay has no underlay row', () => {
    expect(eye(tab(blank()))).toBeNull();
  });
});
