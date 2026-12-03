// EZD-812 (AC-EZD-812-1 "A new detail opens with the photo or PDF as an underlay to trace over."; S10 Entry points
// "photo or PDF underlay"; S10 Decision 10 Underlay start; vault/build/assumptions/EZD-812.md Settled "Underlay file
// and scale"): where a detail's underlay lies and how it is read. The stored image is the prepared photo or PDF page
// (underlay-file.ts); its calibration points are image pixels from the top-left (y down), so the value does not
// depend on the size the image is drawn at. The image is centred on the detail's origin (where a new detail's first
// view looks), image right is +x and image up is +y; one image pixel is `inchesPerPx` detail inches. Pure: no DOM.
import {
  DETAIL_SCALE_IN_PER_FT,
  type DetailData,
  type DetailScale,
  type Point,
} from '@ezdraft/geometry';
import type { ScaleCalibration } from '../../lib/imports/scale-calibration';
import { zoom100Ppi } from '../plan/view';

export type ImageSize = { width: number; height: number };
export type DetailUnderlay = NonNullable<DetailData['underlay']>;
export type UnderlayCalibration = NonNullable<DetailUnderlay['calibration']>;
/** EZD-802 Settled "Scale default": the scale an uncalibrated underlay is sized at. */
const UNCALIBRATED_SCALE: DetailScale = '1-1/2';

export type UnderlayCorners = readonly [Point, Point, Point, Point];
/** The underlay as the canvas draws it: the image and its corners in detail inches. */
export type ShownUnderlay = { image: HTMLCanvasElement; corners: UnderlayCorners };

/**
 * Detail inches per image pixel: the typed length over the clicked distance. With no calibration (the set-scale step
 * skipped), one pixel is one CSS pixel at 100% zoom of the default detail scale, 1 1/2" = 1'-0" (12 px per inch), the
 * same for every scale, so the image stays under what was traced when the detail's scale changes (S10 Decision 1).
 */
export function inchesPerPx(cal: UnderlayCalibration | null): number {
  if (cal !== null) {
    const d = Math.hypot(cal.b.x - cal.a.x, cal.b.y - cal.a.y);
    if (d > 0) return cal.length / d;
  }
  return 1 / zoom100Ppi(DETAIL_SCALE_IN_PER_FT[UNCALIBRATED_SCALE]);
}

/** The detail positions of the image's corners: top-left, top-right, bottom-right, bottom-left. */
export function underlayCorners(cal: UnderlayCalibration | null, size: ImageSize): UnderlayCorners {
  const k = inchesPerPx(cal);
  const hw = (size.width * k) / 2;
  const hh = (size.height * k) / 2;
  return [
    { x: -hw, y: hh },
    { x: hw, y: hh },
    { x: hw, y: -hh },
    { x: -hw, y: -hh },
  ];
}

/** The set-scale step's answer (image pixels as its page points) as the detail keeps it. */
export function calibrationOfImage(cal: ScaleCalibration): UnderlayCalibration {
  return {
    a: { x: cal.a[0], y: cal.a[1] },
    b: { x: cal.b[0], y: cal.b[1] },
    length: cal.lengthIn,
  };
}

/** The detail with its underlay: the stored image (page 1 of what was uploaded) and its calibration. */
export function withUnderlay(
  d: DetailData,
  sourceFileId: string,
  calibration: UnderlayCalibration | null,
): DetailData {
  return { ...d, underlay: { sourceFileId, page: 1, calibration } };
}

export type UnderlayFileKind = 'pdf' | 'jpeg' | 'png' | 'webp' | 'heic';

/** What a picked file is, read from its first bytes (EZD-5603b: never `File.type` or the name); null is neither. */
export function underlayKindOf(
  head: Uint8Array,
  photoKind: (head: Uint8Array) => 'jpeg' | 'png' | 'webp' | 'heic' | null,
): UnderlayFileKind | null {
  // %PDF- (ISO 32000-1 7.5.2 File header).
  if (head.length >= 5 && String.fromCharCode(...head.subarray(0, 5)) === '%PDF-') return 'pdf';
  return photoKind(head);
}
