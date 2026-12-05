// EZD-911 (S11 Send markup back toggle "PDF overlay / DXF layer"): the markup export's formats, on their own so the
// exports route reads them without loading the writers.
export const MARKUP_FORMATS = ['pdf', 'dxf'] as const;
export type MarkupFormat = (typeof MARKUP_FORMATS)[number];
