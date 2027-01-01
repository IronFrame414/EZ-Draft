// EZD-3157 (AC-EZD-3157-3 "the full sheet set with one page per sheet and vector text"): what the PDF export file
// holds, read from its bytes with Node built-ins only: its pages, the pages whose content draws text with a font (the
// BT ... Tj / TJ text operators, so the text is vector text and not a picture of it), its fonts and its images. It
// reads the plain object layout PDFKit writes (pdf-export/write-pdf.ts): numbered objects, page contents as streams,
// plain or FlateDecode; no object streams.
import zlib from 'node:zlib';

const OBJECT = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj\b/g;
const PAGE = /\/Type\s*\/Page(?![A-Za-z])/;
const FONT = /\/Type\s*\/Font\b/;
const IMAGE = /\/Subtype\s*\/Image\b/;
// A text object that shows a string: BT, then a string or array and Tj, TJ, ' or ".
const SHOWS_TEXT = /\bBT\b[\s\S]*?(?:\)|>|\])\s*(?:Tj|TJ|'|")[\s\S]*?\bET\b/;

/** The dictionary and stream bytes of one object's body (latin1 text, one char per byte). */
function split(body) {
  const at = body.search(/\bstream\r?\n/);
  if (at < 0) return { dict: body, stream: null };
  const start = body.indexOf('\n', at) + 1;
  const end = body.lastIndexOf('endstream');
  const raw = body.slice(start, end).replace(/\r?\n$/, '');
  return { dict: body.slice(0, at), stream: Buffer.from(raw, 'latin1') };
}

function decoded(obj) {
  if (obj.stream === null) return '';
  if (!/\/FlateDecode\b/.test(obj.dict)) return obj.stream.toString('latin1');
  try {
    return zlib.inflateSync(obj.stream).toString('latin1');
  } catch {
    return '';
  }
}

/** The object numbers a page's /Contents names (one reference or an array of them). */
function contentsOf(dict) {
  const m = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(dict);
  if (!m) return [];
  return [...m[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((r) => Number(r[1]));
}

/**
 * The facts of one PDF file: `{ pages, textPages, fonts, images }`, or `{ error: 'not_pdf' }` for bytes that are not
 * a PDF. `textPages` counts the pages whose content streams show text with a font.
 */
export function pdfFacts(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  if (!text.startsWith('%PDF-')) return { error: 'not_pdf' };
  const objects = new Map();
  for (const m of text.matchAll(OBJECT)) objects.set(Number(m[1]), split(m[3]));
  let pages = 0;
  let textPages = 0;
  let fonts = 0;
  let images = 0;
  for (const obj of objects.values()) {
    if (FONT.test(obj.dict)) fonts++;
    if (IMAGE.test(obj.dict)) images++;
    if (!PAGE.test(obj.dict)) continue;
    pages++;
    const content = contentsOf(obj.dict)
      .map((n) => objects.get(n))
      .filter((o) => o !== undefined)
      .map(decoded)
      .join('\n');
    if (SHOWS_TEXT.test(content)) textPages++;
  }
  return { pages, textPages, fonts, images };
}
