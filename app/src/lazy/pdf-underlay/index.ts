// EZD-304 (11 Performance rule 7; ARCH Entry points and lazy modules): pdf.js for the set-scale step and the plan
// underlay, with the set-scale dialog, loaded through lazyModule when a PDF is first shown, so pdf.js stays out of
// every entry. EZD-812: and the detail underlay start (drawPdfPageImage).
export {
  drawPdfPageImage,
  drawUnderlay,
  openPdfPage,
  UNDERLAY_MAX_PX,
  type PdfPage,
} from './pdf-page';
// EZD-3073: a plan image (JPEG or PNG) opened as a page, and the opener for either underlay kind.
export {
  imagePage,
  openImagePage,
  openUnderlayPage,
  type UnderlayFileKind,
} from './image-page';
export { ScaleCalibrationDialog, type ScaleCalibrationProps } from './ScaleCalibrationDialog';
export { PdfUnderlayPart, type PdfUnderlayPartProps, type UnderlayPdf } from './PdfUnderlayPart';
