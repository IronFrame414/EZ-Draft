// EZD-3157 (AC-EZD-3157-3 "the full sheet set with one page per sheet and vector text"): what the PDF export file
// holds, read from its bytes with Node built-ins only: its pages, the pages whose content draws text with a font (the
// BT ... Tj / TJ text operators, so the text is vector text and not a picture of it), its fonts and its images. It
// reads the plain object layout PDFKit writes (pdf-export/write-pdf.ts): numbered objects, page contents as streams,
// plain or FlateDecode; no object streams.
import zlib from 'node:zlib';

// An object's header: its number, generation and `obj`, at the start of a line or after whitespace.
const HEADER = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
const PAGE = /\/Type\s*\/Page(?![A-Za-z])/;
const FONT = /\/Type\s*\/Font\b/;
const IMAGE = /\/Subtype\s*\/Image\b/;
// A text object that shows a string: BT, then a string or array and Tj, TJ, ' or ".
const SHOWS_TEXT = /\bBT\b[\s\S]*?(?:\)|>|\])\s*(?:Tj|TJ|'|")[\s\S]*?\bET\b/;
const STREAM = /\bstream(?:\r\n|\n)/g;
const ENDOBJ = /\bendobj\b/g;

/** The index of the first match of `re` in `text` at or after `from`, with its length; null when none. */
function find(re, text, from) {
  re.lastIndex = from;
  const m = re.exec(text);
  return m === null ? null : { at: m.index, end: m.index + m[0].length };
}

/**
 * Every object of the file, number -> `{ dict, stream }` (latin1 text, one char per byte). EZD-3112: a stream's bytes
 * are read by its /Length (a direct number, or a reference to an object holding one), never by searching for
 * `endstream` or `endobj`, which compressed or image bytes can hold; a stream whose length cannot be read falls back to
 * the last `endstream` before its `endobj`.
 */
function readObjects(text) {
  const objects = new Map();
  const pending = [];
  let from = 0;
  for (;;) {
    const h = find(HEADER, text, from);
    if (h === null) break;
    const num = Number(/(\d+)\s+\d+\s+obj$/.exec(text.slice(h.at, h.end))[1]);
    const s = find(STREAM, text, h.end);
    const e = find(ENDOBJ, text, h.end);
    if (e === null) break;
    if (s === null || s.at > e.at) {
      objects.set(num, { dict: text.slice(h.end, e.at), stream: null });
      from = e.end;
      continue;
    }
    const dict = text.slice(h.end, s.at);
    const direct = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(dict);
    const ref = /\/Length\s+(\d+)\s+\d+\s+R/.exec(dict);
    if (direct !== null) {
      const end = s.end + Number(direct[1]);
      objects.set(num, { dict, stream: Buffer.from(text.slice(s.end, end), 'latin1') });
      const after = find(ENDOBJ, text, end);
      from = after === null ? end : after.end;
      continue;
    }
    // The length is in another object (maybe a later one) or missing: the bytes up to the last endstream before the
    // first endobj after the last endstream.
    const es = text.indexOf('endstream', s.end);
    const close = es < 0 ? null : find(ENDOBJ, text, es);
    const stop = close === null ? e.at : close.at;
    const lastEs = text.lastIndexOf('endstream', stop);
    const raw = text.slice(s.end, lastEs > s.end ? lastEs : stop).replace(/\r?\n$/, '');
    const obj = { dict, stream: Buffer.from(raw, 'latin1') };
    objects.set(num, obj);
    if (ref !== null) pending.push({ obj, start: s.end, lengthObj: Number(ref[1]) });
    from = close === null ? e.end : close.end;
  }
  for (const p of pending) {
    const len = objects.get(p.lengthObj);
    const n = len === undefined ? NaN : Number(len.dict.trim());
    if (Number.isInteger(n) && n >= 0) p.obj.stream = Buffer.from(text.slice(p.start, p.start + n), 'latin1');
  }
  return objects;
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
  const objects = readObjects(text);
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
