// EZD-710 (S13 Data shown "Title block", Decisions 5, 6, 10; S15b Decisions 1-3; 09h Sheet set rules "Title block";
// Q-0182; R24 #7; boards S13Sheets, S15bTitleBlock; AC-EZD-710-1): the sheet title block as SVG markup in paper
// inches, for the sheet preview and later the PDF (R7: one drawing feeds both). Pure; no DOM.
//
// The layout is fixed (S15b Decision 1) and designed for the 24x36 column (4.5" wide, 23" tall inside the border);
// every height and text size scales with the column height, so 11x17 is the same block smaller (board S15b "text
// scales with the sheet"). At 24x36 the seal box is 3" x 3" (S13 Data shown) and the department approval stamp area
// is a separate 3" x 3" box below it (board S15b "PBC 3" x 3""); they stack because two 3" boxes do not fit side by
// side in 4.5" (vault/build/assumptions.md EZD-710). A set without stamp areas (the client set, S13 Decision 10)
// draws neither box and gives the room to the revisions table. Every text is escaped: names are typed by users.
// EZD-3088b (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper", audit spec Q1; AC-EZD-3088b-2): on
// letter (11 x 8 1/2) the column (w/8 = 1.375" wide, 8.15" tall) is narrower than the design scaled by its height
// (4.5 x 8.15 / 23 = 1.59"), so the block scales by whichever of width and height is tighter; the height left over goes
// to the sheet number box. 24x36 (k = 1) and 11x17 (height is tighter) are unchanged. A one-line value is cut to its
// box with an ellipsis, so no text leaves the column at any size.
import { escapeXml } from './sheet-svg';
import { DRAWING_FONTS, measureTextPt } from './text';

// The design column at 24x36, paper inches.
export const TITLE_BLOCK_DESIGN = { width: 4.5, height: 23 } as const;
// The seal box and the stamp area at 24x36, paper inches (S13 Data shown "3\" x 3\" clear").
export const SEAL_BOX_IN = 3;
export const STAMP_AREA_IN = 3;

export type TitleBlockRect = { x: number; y: number; width: number; height: number };

export type TitleBlockRevisionRow = { no: string; date: string; description: string };

// What one sheet's title block prints, already in sheet words (permit sheets are English only, S13 Decision 7).
// An unfilled value is ''.
export type TitleBlockValues = {
  // Null when the company block is switched off (S15b "Show company logo, license and contact").
  company: { name: string; license: string; contact: string[]; logoUrl: string | null } | null;
  projectName: string;
  address: string;
  codeEdition: string;
  scopeOfWork: string;
  owner: string;
  parcel: string;
  revisions: readonly TitleBlockRevisionRow[];
  // The seal box and the department approval stamp area (permit set only, S13 Decisions 5, 10).
  stampAreas: boolean;
  drawn: string;
  checked: string;
  date: string;
  scale: string;
  sheetTitle: string;
  sheetNumber: string;
  revision: string;
  // "4 OF 10".
  sheetOf: string;
};

// The named boxes of the block, paper inches, top to bottom.
export type TitleBlockLayout = {
  column: TitleBlockRect;
  // Paper inches per design inch (1 at 24x36).
  k: number;
  company: TitleBlockRect;
  project: TitleBlockRect;
  revisions: TitleBlockRect;
  seal: TitleBlockRect | null;
  stamp: TitleBlockRect | null;
  signature: TitleBlockRect | null;
  drawn: TitleBlockRect;
  checked: TitleBlockRect;
  date: TitleBlockRect;
  scale: TitleBlockRect;
  sheetTitle: TitleBlockRect;
  sheet: TitleBlockRect;
};

// Design heights at 24x36, inches. The seal section holds a label row, the seal box, a label row, the stamp area and
// the signature and date line.
const H = {
  company: 2.25,
  project: 3.5,
  revisions: 2.5,
  sealLabel: 0.25,
  gap: 0.15,
  signature: 0.45,
  cellRow: 0.6,
  sheetTitle: 0.9,
};
const SEAL_SECTION = 2 * H.sealLabel + SEAL_BOX_IN + STAMP_AREA_IN + 3 * H.gap + H.signature;

// Paper inches per design inch: the design column fitted inside the column (EZD-3088b).
export function titleBlockScale(column: Pick<TitleBlockRect, 'width' | 'height'>): number {
  return Math.min(column.height / TITLE_BLOCK_DESIGN.height, column.width / TITLE_BLOCK_DESIGN.width);
}

export function titleBlockLayout(column: TitleBlockRect, stampAreas: boolean): TitleBlockLayout {
  const k = titleBlockScale(column);
  const { x, width } = column;
  let y = column.y;
  const take = (h: number): TitleBlockRect => {
    const r = { x, y, width, height: h * k };
    y += h * k;
    return r;
  };
  const company = take(H.company);
  const project = take(H.project);
  const revisions = take(H.revisions + (stampAreas ? 0 : SEAL_SECTION));
  let seal: TitleBlockRect | null = null;
  let stamp: TitleBlockRect | null = null;
  let signature: TitleBlockRect | null = null;
  if (stampAreas) {
    const section = take(SEAL_SECTION);
    const boxX = x + (width - SEAL_BOX_IN * k) / 2;
    let sy = section.y + H.sealLabel * k;
    seal = { x: boxX, y: sy, width: SEAL_BOX_IN * k, height: SEAL_BOX_IN * k };
    sy += (SEAL_BOX_IN + H.gap + H.sealLabel) * k;
    stamp = { x: boxX, y: sy, width: STAMP_AREA_IN * k, height: STAMP_AREA_IN * k };
    sy += (STAMP_AREA_IN + H.gap) * k;
    signature = { x, y: sy, width, height: H.signature * k };
  }
  const row1 = take(H.cellRow);
  const row2 = take(H.cellRow);
  const half = width / 2;
  const drawn = { ...row1, width: half };
  const checked = { ...row1, x: x + half, width: half };
  const date = { ...row2, width: half };
  const scale = { ...row2, x: x + half, width: half };
  const sheetTitle = take(H.sheetTitle);
  const sheet = { x, y, width, height: column.y + column.height - y };
  return {
    column,
    k,
    company,
    project,
    revisions,
    seal,
    stamp,
    signature,
    drawn,
    checked,
    date,
    scale,
    sheetTitle,
    sheet,
  };
}

const INK = '#000000';
const GREY = '#6b6b6b';
const MONO = "'DM Mono', monospace";
const SANS = "'Instrument Sans', sans-serif";
// Text sizes at 24x36, points.
const PT = { label: 5, value: 7, project: 9, company: 13, title: 10, number: 54, rev: 7 };
const PEN = 0.18 / 25.4;
const HEAVY = 0.35 / 25.4;

const num = (n: number): string => {
  const r = Math.round(n * 1e5) / 1e5;
  return Object.is(r, -0) ? '0' : String(r);
};

// The font a title block text prints in (the PDF writer draws 'sans' in Instrument Sans 600, 'mono' in DM Mono).
const fontOf = (family: 'mono' | 'sans') => DRAWING_FONTS[family === 'sans' ? 'instrument-sans-600' : 'dm-mono-400'];

// A text's width in paper inches at `sizeIn`.
export function titleBlockTextWidth(text: string, sizeIn: number, family: 'mono' | 'sans' = 'mono'): number {
  return measureTextPt(fontOf(family), text, sizeIn * 72) / 72;
}

// EZD-3088b: one line no wider than `width` paper inches; a longer text is cut and ends in an ellipsis.
export function fitLine(text: string, width: number, sizeIn: number, family: 'mono' | 'sans' = 'mono'): string {
  if (titleBlockTextWidth(text, sizeIn, family) <= width) return text;
  const chars = [...text];
  for (let n = chars.length - 1; n > 0; n--) {
    const cut = `${chars.slice(0, n).join('').trimEnd()}…`;
    if (titleBlockTextWidth(cut, sizeIn, family) <= width) return cut;
  }
  return '';
}

// Breaks text into lines no wider than `width` paper inches in DM Mono (or `family`) at `sizeIn`; a word longer than a
// line is cut.
export function wrapText(
  text: string,
  width: number,
  sizeIn: number,
  maxLines: number,
  family: 'mono' | 'sans' = 'mono',
): string[] {
  const fits = (s: string) => titleBlockTextWidth(s, sizeIn, family) <= width;
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter((w) => w.length > 0)) {
      const next = line === '' ? word : `${line} ${word}`;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line !== '') lines.push(line);
      line = word;
      while (!fits(line) && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && !fits(line.slice(0, cut))) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line !== '') lines.push(line);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitLine(`${kept[maxLines - 1]!.replace(/.$/, '')}…`, width, sizeIn, family);
  return kept;
}

type TextOpts = {
  sizePt: number;
  family?: 'mono' | 'sans';
  anchor?: 'start' | 'middle' | 'end';
  fill?: string;
  weight?: number;
  field?: string;
  part?: string;
};

// EZD-2109 (R7: one drawing feeds the sheet preview and the PDF): the title block as drawing items in paper inches
// (y down, text y is the alphabetic baseline). titleBlockSvg writes them as SVG; the PDF writer and the client sheet
// images draw the same items (app/src/server/jobs/pdf-export/write-pdf.ts), so every output prints the same block.
export type TitleBlockItem =
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      // Paper inches.
      size: number;
      family: 'mono' | 'sans';
      weight: number | null;
      anchor: 'start' | 'middle' | 'end';
      fill: string;
      // The value's field (data-field), absent on labels.
      field?: string;
      // A label that belongs to a box: 'seal-label', 'stamp-label'.
      part?: string;
    }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number }
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      pen: number;
      // On and off lengths, paper inches; null is solid.
      dash: [number, number] | null;
      // 'seal', 'stamp', or 'column' (the block's outline).
      part: string;
    }
  | { kind: 'image'; href: string; x: number; y: number; width: number; height: number; part: 'logo' };

export function titleBlockItems(values: TitleBlockValues, column: TitleBlockRect): TitleBlockItem[] {
  const L = titleBlockLayout(column, values.stampAreas);
  const { k } = L;
  const pad = 0.1 * k;
  const out: TitleBlockItem[] = [];
  const size = (pt: number) => (pt / 72) * k;
  const text = (x: number, y: number, s: string, o: TextOpts) => {
    out.push({
      kind: 'text',
      x,
      y,
      text: s,
      size: size(o.sizePt),
      family: o.family ?? 'mono',
      weight: o.weight ?? null,
      anchor: o.anchor ?? 'start',
      fill: o.fill ?? INK,
      ...(o.field === undefined ? {} : { field: o.field }),
      ...(o.part === undefined ? {} : { part: o.part }),
    });
  };
  const label = (r: TitleBlockRect, s: string, dy = 0) =>
    text(r.x + pad, r.y + pad + size(PT.label) + dy, s, { sizePt: PT.label, fill: GREY });
  const rule = (y: number, x1 = L.column.x, x2 = L.column.x + L.column.width) =>
    out.push({ kind: 'line', x1, y1: y, x2, y2: y, width: PEN });
  const vrule = (x: number, y1: number, y2: number) => out.push({ kind: 'line', x1: x, y1, x2: x, y2, width: PEN });
  const box = (r: TitleBlockRect, part: string, dashed: boolean) =>
    out.push({ kind: 'rect', ...r, pen: PEN, dash: dashed ? [0.06 * k, 0.04 * k] : null, part });
  const line = (lh: number) => size(lh) * 1.35;
  const innerW = L.column.width - 2 * pad;
  // EZD-3088b: a one-line value cut to the width it has.
  const fit = (s: string, w: number, pt: number, family: 'mono' | 'sans' = 'mono') =>
    fitLine(s, w, size(pt), family);
  // The room a right-aligned value has after its label on the same line.
  const after = (lbl: string) => innerW - titleBlockTextWidth(lbl, size(PT.label)) - pad;

  // Company: logo, name, license, contact (S15b switch).
  const c = L.company;
  if (values.company !== null) {
    let cy = c.y + pad;
    if (values.company.logoUrl !== null) {
      const lh = 0.6 * k;
      out.push({ kind: 'image', href: values.company.logoUrl, x: c.x + pad, y: cy, width: innerW, height: lh, part: 'logo' });
      cy += lh + 0.05 * k;
    }
    for (const l of wrapText(values.company.name.toUpperCase(), innerW, size(PT.company), 2, 'sans')) {
      cy += line(PT.company);
      text(c.x + c.width / 2, cy, l, {
        sizePt: PT.company,
        family: 'sans',
        anchor: 'middle',
        weight: 600,
        field: 'company',
      });
    }
    for (const l of values.company.contact) {
      cy += line(PT.label);
      text(c.x + c.width / 2, cy, fit(l, innerW, PT.label), { sizePt: PT.label, anchor: 'middle', fill: GREY, field: 'contact' });
    }
    const ly = c.y + c.height - pad;
    text(c.x + pad, ly, 'LICENSE', { sizePt: PT.label, fill: GREY });
    text(c.x + c.width - pad, ly, fit(values.company.license, after('LICENSE'), PT.value), {
      sizePt: PT.value,
      anchor: 'end',
      field: 'license',
    });
  }
  rule(c.y + c.height);

  // Project: name, address, code edition and scope of work under the address (S13 Decision 6), owner, PCN.
  const p = L.project;
  label(p, 'PROJECT');
  let py = p.y + pad + size(PT.label);
  py += line(PT.project);
  text(p.x + pad, py, fit(values.projectName.toUpperCase(), innerW, PT.project), { sizePt: PT.project, weight: 600, field: 'project' });
  for (const l of wrapText(values.address, innerW, size(PT.value), 2)) {
    py += line(PT.value);
    text(p.x + pad, py, l, { sizePt: PT.value, field: 'address' });
  }
  py += line(PT.value);
  text(p.x + pad, py, fit(values.codeEdition, innerW, PT.value), { sizePt: PT.value, field: 'code_edition' });
  for (const l of wrapText(values.scopeOfWork, innerW, size(PT.value), 4)) {
    py += line(PT.value);
    text(p.x + pad, py, l, { sizePt: PT.value, field: 'scope_of_work' });
  }
  const oy = p.y + p.height - pad - line(PT.label) * 2 - line(PT.value);
  text(p.x + pad, oy, 'OWNER', { sizePt: PT.label, fill: GREY });
  text(p.x + p.width - pad, oy, fit(values.owner, after('OWNER'), PT.value), { sizePt: PT.value, anchor: 'end', field: 'owner' });
  const pcy = oy + line(PT.value);
  text(p.x + pad, pcy, 'PCN', { sizePt: PT.label, fill: GREY });
  text(p.x + p.width - pad, pcy, fit(values.parcel, after('PCN'), PT.value), { sizePt: PT.value, anchor: 'end', field: 'parcel' });
  text(p.x + pad, pcy + line(PT.label), 'From property appraiser link', { sizePt: PT.label, fill: GREY });
  rule(p.y + p.height);

  // Revisions table: no, date, description.
  const r = L.revisions;
  label(r, 'REVISIONS');
  const colNo = r.x + pad;
  const colDate = r.x + 0.45 * k;
  const colDesc = r.x + 1.45 * k;
  let ry = r.y + pad + size(PT.label) + line(PT.label);
  text(colNo, ry, 'NO', { sizePt: PT.label, fill: GREY });
  text(colDate, ry, 'DATE', { sizePt: PT.label, fill: GREY });
  text(colDesc, ry, 'DESCRIPTION', { sizePt: PT.label, fill: GREY });
  rule(ry + 0.06 * k);
  for (const row of values.revisions) {
    ry += line(PT.value);
    if (ry > r.y + r.height - pad) break;
    text(colNo, ry, fit(row.no, colDate - colNo - pad, PT.value), { sizePt: PT.value, field: 'revision_no' });
    text(colDate, ry, fit(row.date, colDesc - colDate - pad, PT.value), { sizePt: PT.value, field: 'revision_date' });
    text(colDesc, ry, fit(row.description, r.x + r.width - pad - colDesc, PT.value), {
      sizePt: PT.value,
      field: 'revision_description',
    });
  }
  rule(r.y + r.height);

  // Seal box and department approval stamp area, both blank (S13 Decision 5), then signature and date.
  if (L.seal !== null && L.stamp !== null && L.signature !== null) {
    text(L.seal.x, L.seal.y - 0.07 * k, 'SEAL', { sizePt: PT.label, fill: GREY, part: 'seal-label' });
    box(L.seal, 'seal', true);
    text(L.stamp.x, L.stamp.y - 0.07 * k, 'DEPT. APPROVAL', { sizePt: PT.label, fill: GREY, part: 'stamp-label' });
    box(L.stamp, 'stamp', true);
    const s = L.signature;
    const sy = s.y + s.height - pad;
    rule(sy - size(PT.label) - 0.04 * k, s.x + pad, s.x + s.width * 0.6);
    rule(sy - size(PT.label) - 0.04 * k, s.x + s.width * 0.65, s.x + s.width - pad);
    text(s.x + pad, sy, 'SIGNATURE', { sizePt: PT.label, fill: GREY });
    text(s.x + s.width * 0.65, sy, 'DATE', { sizePt: PT.label, fill: GREY });
    rule(s.y + s.height);
  }

  // Drawn, checked, date, scale.
  const cell = (b: TitleBlockRect, name: string, value: string, field: string) => {
    label(b, name);
    text(b.x + pad, b.y + b.height - pad, fit(value, b.width - 2 * pad, PT.value), { sizePt: PT.value, field });
  };
  cell(L.drawn, 'DRAWN', values.drawn, 'drawn');
  cell(L.checked, 'CHECKED', values.checked, 'checked');
  cell(L.date, 'DATE', values.date, 'date');
  cell(L.scale, 'SCALE', values.scale, 'scale');
  vrule(L.drawn.x + L.drawn.width, L.drawn.y, L.date.y + L.date.height);
  rule(L.drawn.y + L.drawn.height);
  rule(L.date.y + L.date.height);

  // Sheet title.
  const t = L.sheetTitle;
  label(t, 'SHEET TITLE');
  text(t.x + pad, t.y + t.height - pad, fit(values.sheetTitle.toUpperCase(), innerW, PT.title, 'sans'), {
    sizePt: PT.title,
    family: 'sans',
    weight: 600,
    field: 'sheet_title',
  });
  rule(t.y + t.height);

  // Sheet number, revision and "x OF y".
  const sh = L.sheet;
  label(sh, 'SHEET');
  const mid = sh.x + sh.width / 2;
  const ny = sh.y + sh.height * 0.55;
  text(mid, ny, fit(values.sheetNumber, innerW, PT.number, 'sans'), {
    sizePt: PT.number,
    family: 'sans',
    anchor: 'middle',
    weight: 600,
    field: 'sheet_number',
  });
  text(mid, ny + line(PT.rev) * 2, fit(values.revision, innerW, PT.rev), { sizePt: PT.rev, anchor: 'middle', field: 'revision' });
  text(mid, sh.y + sh.height - pad, fit(values.sheetOf, innerW, PT.label), { sizePt: PT.label, anchor: 'middle', field: 'sheet_of' });

  out.push({ kind: 'rect', ...L.column, pen: HEAVY, dash: null, part: 'column' });
  return out;
}

export function titleBlockSvg(values: TitleBlockValues, column: TitleBlockRect): string {
  const out: string[] = [`<g data-testid="title-block" data-part="title-block">`];
  for (const it of titleBlockItems(values, column)) {
    switch (it.kind) {
      case 'text': {
        const field = it.field === undefined ? '' : ` data-field="${it.field}"`;
        const weight = it.weight === null ? '' : ` font-weight="${it.weight}"`;
        const family = it.family === 'sans' ? SANS : MONO;
        out.push(
          `<text x="${num(it.x)}" y="${num(it.y)}" font-family="${escapeXml(family)}" font-size="${num(it.size)}"${weight} text-anchor="${it.anchor}" fill="${it.fill}"${field}>${escapeXml(it.text)}</text>`,
        );
        break;
      }
      case 'line':
        out.push(
          `<line x1="${num(it.x1)}" y1="${num(it.y1)}" x2="${num(it.x2)}" y2="${num(it.y2)}" stroke="${INK}" stroke-width="${num(it.width)}"/>`,
        );
        break;
      case 'rect': {
        const dash = it.dash === null ? '' : ` stroke-dasharray="${num(it.dash[0])} ${num(it.dash[1])}"`;
        const part = it.part === 'column' ? '' : ` data-part="${it.part}"`;
        out.push(
          `<rect x="${num(it.x)}" y="${num(it.y)}" width="${num(it.width)}" height="${num(it.height)}" fill="none" stroke="${INK}" stroke-width="${num(it.pen)}"${dash}${part}/>`,
        );
        break;
      }
      case 'image':
        out.push(
          `<image href="${escapeXml(it.href)}" x="${num(it.x)}" y="${num(it.y)}" width="${num(it.width)}" height="${num(it.height)}" preserveAspectRatio="xMidYMid meet" data-part="logo"/>`,
        );
        break;
    }
  }
  out.push('</g>');
  return out.join('');
}
