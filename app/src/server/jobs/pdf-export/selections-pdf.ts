// EZD-1212 (W10 step 4 "Generate the branded selections PDF: approved render per room, product list with photos (no
// prices), signature page"; 08 Exports "Selections PDF · PDF, branded"; AC-EZD-1212-1 "The default PDF contains no
// prices"; vault/build/assumptions/EZD-1212.md Settled "How and when the PDF is made"): the Selections PDF writer.
// Pages in, bytes out; no database.
//
// Letter size (612 x 792 pt), portrait. Pages, in order:
// 1. Cover: the company logo (when there is one), the company name, its license number, "Selections", the project
//    name and the version label.
// 2. One page per render shared in the send, in send order: its name above, the image fitted to the page, and the
//    EZD-1111 label under it.
// 3. "Products": each offer's label with the chosen item's thumbnail, name, and brand and finish (or the edge profile's
//    name and section drawing); then "Still open" with the labels of the offers the client left open.
// 4. "Signature": the printed name, the signature image, "Approved by {name} on {date} at {time}" and the version label.
//
// 5. EZD-1609 (assumptions EZD-1609 Settled "Optional allowance summary"): only when the send ticked it, a last page
//    "Allowance summary": per allowance category its items with their sell price ("Price") and the category "Total".
//    EZD-1618 (Q-0793; assumptions EZD-1618 Settled "Allowance budgets"): when any category has a project budget the
//    page adds a "Budget" column right of "Price"; a budgeted category prints its budget there on its Total row and
//    "Over by $x", "Under by $x" or "On budget" on the line under it. A category with no budget shows items and total
//    only. With no budget at all the page is as EZD-1609 drew it.
//
// Without the allowance summary the input has no price field, so nothing here can print one. Images arrive as PNG or JPEG (the job converts the rest
// with sharp). Typed text goes through scope-text.ts, so a character PDFKit cannot embed is drawn as its outline.
import PDFDocument from 'pdfkit';
import { budgetStatus } from '../../../lib/projects/allowance-budgets';
import { SCOPE_RENDER_LABEL } from './scope-renders';
import { printText, textWidth } from './scope-text';
import { fonts, PT_PER_IN, type FontName } from './write-pdf';

// Wording (assumptions EZD-1202 "PDF headings", confirmed by Josh Q-0803; EZD-1212 Open rows for the rest).
export const SELECTIONS_HEADING = 'Selections';
export const PRODUCTS_HEADING = 'Products';
export const STILL_OPEN_HEADING = 'Still open';
export const SIGNATURE_HEADING = 'Signature';
export const licenseLine = (no: string) => `License ${no}`;
export const approvedLine = (name: string, date: string, time: string) => `Approved by ${name} on ${date} at ${time}`;
// EZD-1609 wording (assumptions EZD-1609 Settled "Wording for Josh to confirm").
export const ALLOWANCE_SUMMARY_HEADING = 'Allowance summary';
export const PRICE_COLUMN = 'Price';
export const TOTAL_COLUMN = 'Total';
// EZD-1618 wording (assumptions EZD-1618 Settled "Wording for Josh to confirm").
export const BUDGET_COLUMN = 'Budget';
export const overBy = (amount: string) => `Over by ${amount}`;
export const underBy = (amount: string) => `Under by ${amount}`;
export const ON_BUDGET = 'On budget';
/** "$1,234.50" from cents. */
export const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** EZD-1609: one allowance category of the summary page, its items with their sell price in cents (null: no price). */
export type AllowanceSummaryGroup = {
  category: string;
  items: { name: string; cents: number | null }[];
  /** EZD-1618: the project's budget for the category in cents; absent with no budget. */
  budgetCents?: number;
};

/** EZD-1618: the line under a budgeted category, from its total and budget in cents. */
export function budgetLine(totalCents: number, budgetCents: number): string {
  const s = budgetStatus(totalCents, budgetCents);
  if (s.kind === 'over') return overBy(dollars(s.cents));
  if (s.kind === 'under') return underBy(dollars(s.cents));
  return ON_BUDGET;
}

const W = 8.5;
const H = 11;
const MARGIN = 0.75;
const CONTENT_W = W - 2 * MARGIN;
const INK = '#000000';
const MUTED = '#555555';
const RULE = '#bbbbbb';
const HEAD: FontName = 'instrument-sans-600';
const BODY: FontName = 'dm-mono-400';

const pt = (inches: number) => inches * PT_PER_IN;

export type SelectionsProduct = {
  /** The offer's label ("Kitchen backsplash", "Countertop edge · Island"). */
  label: string;
  /** The chosen item's or profile's name. */
  name: string;
  /** "{brand} · {finish}" for a catalog item, when either is known. */
  detail: string | null;
  /** The item's thumbnail or the profile's section drawing, as PNG or JPEG. */
  image: Uint8Array | null;
};

export type SelectionsPdfInput = {
  title: string;
  company: { name: string; licenseNo: string | null; logo: Uint8Array | null };
  projectName: string;
  /** "Version 2" or "Rev 1". */
  versionLabel: string;
  renders: { label: string; image: Uint8Array }[];
  products: SelectionsProduct[];
  /** The labels of the offers left open, in the send's order. */
  open: string[];
  signature: { printedName: string; image: Uint8Array; date: string; time: string };
  /** EZD-1609: the Allowance summary page, only when the send ticked it. */
  allowanceSummary?: AllowanceSummaryGroup[];
};

type Box = { x: number; y: number; w: number; h: number };

export function writeSelectionsPdf(input: SelectionsPdfInput): Promise<Uint8Array> {
  const doc = new PDFDocument({
    size: [pt(W), pt(H)],
    margin: 0,
    font: null,
    autoFirstPage: false,
    info: { Title: input.title, Creator: 'EZ Draft', Producer: 'EZ Draft' },
  });
  for (const [name, bytes] of Object.entries(fonts())) doc.registerFont(name, bytes);
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });

  const page = (bookmark: string) => {
    doc.addPage({ size: [pt(W), pt(H)], margin: 0 });
    doc.outline.addItem(bookmark);
  };
  // Text cut to fit `maxIn` inches with an ellipsis.
  const fit = (s: string, font: FontName, size: number, maxIn: number): string => {
    if (textWidth(doc, font, size, s) <= pt(maxIn)) return s;
    let out = s;
    while (out.length > 1 && textWidth(doc, font, size, `${out}…`) > pt(maxIn)) out = out.slice(0, -1);
    return `${out.trimEnd()}…`;
  };
  const text = (s: string, font: FontName, size: number, x: number, y: number, color = INK, maxIn = CONTENT_W) =>
    printText(doc, font, size, fit(s, font, size, maxIn), pt(x), pt(y), color);
  const centred = (s: string, font: FontName, size: number, y: number, color = INK) => {
    const line = fit(s, font, size, CONTENT_W);
    const w = textWidth(doc, font, size, line) / PT_PER_IN;
    printText(doc, font, size, line, pt((W - w) / 2), pt(y), color);
  };
  const image = (bytes: Uint8Array, box: Box) =>
    doc.image(Buffer.from(bytes), pt(box.x), pt(box.y), {
      fit: [pt(box.w), pt(box.h)],
      align: 'center',
      valign: 'center',
    });
  const rule = (y: number) =>
    doc.lineWidth(0.5).undash().strokeColor(RULE).moveTo(pt(MARGIN), pt(y)).lineTo(pt(W - MARGIN), pt(y)).stroke();
  const heading = (s: string) => {
    text(s, HEAD, 18, MARGIN, MARGIN + 0.3);
    text(`${input.projectName} · ${input.versionLabel}`, BODY, 9, MARGIN, MARGIN + 0.55, MUTED);
    rule(MARGIN + 0.7);
  };

  // 1. Cover.
  page(SELECTIONS_HEADING);
  let y = 2;
  if (input.company.logo !== null) {
    image(input.company.logo, { x: (W - 3) / 2, y: 1.25, w: 3, h: 1.5 });
    y = 3.4;
  }
  centred(input.company.name, HEAD, 20, y);
  if (input.company.licenseNo !== null && input.company.licenseNo.trim() !== '') {
    centred(licenseLine(input.company.licenseNo.trim()), BODY, 10, y + 0.35, MUTED);
  }
  centred(SELECTIONS_HEADING, HEAD, 32, 5.5);
  centred(input.projectName, HEAD, 16, 6.1);
  centred(input.versionLabel, BODY, 11, 6.45, MUTED);

  // 2. One page per render.
  for (const r of input.renders) {
    page(r.label);
    text(r.label, HEAD, 16, MARGIN, MARGIN + 0.3);
    text(`${input.projectName} · ${input.versionLabel}`, BODY, 9, MARGIN, MARGIN + 0.55, MUTED);
    image(r.image, { x: MARGIN, y: MARGIN + 0.8, w: CONTENT_W, h: H - 2 * MARGIN - 1.3 });
    text(SCOPE_RENDER_LABEL, BODY, 9, MARGIN, H - MARGIN - 0.1, MUTED);
  }

  // 3. Products, then the open items.
  const ROW = 1.3;
  const THUMB = 1.1;
  const FIRST_ROW = MARGIN + 0.9;
  const LAST = H - MARGIN;
  page(PRODUCTS_HEADING);
  heading(PRODUCTS_HEADING);
  y = FIRST_ROW;
  for (const p of input.products) {
    if (y + ROW > LAST) {
      page(PRODUCTS_HEADING);
      heading(PRODUCTS_HEADING);
      y = FIRST_ROW;
    }
    if (p.image !== null) image(p.image, { x: MARGIN, y, w: THUMB, h: THUMB });
    else doc.lineWidth(0.5).undash().strokeColor(RULE).rect(pt(MARGIN), pt(y), pt(THUMB), pt(THUMB)).stroke();
    const tx = MARGIN + THUMB + 0.25;
    const tw = W - MARGIN - tx;
    text(p.label, BODY, 9, tx, y + 0.25, MUTED, tw);
    text(p.name, HEAD, 13, tx, y + 0.55, INK, tw);
    if (p.detail !== null) text(p.detail, BODY, 10, tx, y + 0.8, INK, tw);
    y += ROW;
  }
  if (input.open.length > 0) {
    if (y + 0.9 > LAST) {
      page(PRODUCTS_HEADING);
      heading(PRODUCTS_HEADING);
      y = FIRST_ROW;
    }
    text(STILL_OPEN_HEADING, HEAD, 13, MARGIN, y + 0.3);
    y += 0.6;
    for (const label of input.open) {
      if (y > LAST) {
        page(PRODUCTS_HEADING);
        heading(PRODUCTS_HEADING);
        y = FIRST_ROW + 0.2;
      }
      text(label, BODY, 10, MARGIN, y);
      y += 0.25;
    }
  }

  // 4. Signature.
  page(SIGNATURE_HEADING);
  heading(SIGNATURE_HEADING);
  const s = input.signature;
  text(s.printedName, HEAD, 14, MARGIN, MARGIN + 1.3);
  image(s.image, { x: MARGIN, y: MARGIN + 1.5, w: 4, h: 1.6 });
  rule(MARGIN + 3.2);
  text(approvedLine(s.printedName, s.date, s.time), BODY, 10, MARGIN, MARGIN + 3.5);
  text(input.versionLabel, BODY, 10, MARGIN, MARGIN + 3.75, MUTED);

  // 5. Allowance summary (EZD-1609), the last page.
  if (input.allowanceSummary !== undefined) {
    const budgeted = input.allowanceSummary.some((g) => g.budgetCents !== undefined);
    const BUDGET_X = W - MARGIN - 1.4;
    const PRICE_X = budgeted ? BUDGET_X - 1.5 : BUDGET_X;
    const NAME_W = PRICE_X - MARGIN - 0.2;
    const LINE = 0.25;
    const top = () => {
      page(ALLOWANCE_SUMMARY_HEADING);
      heading(ALLOWANCE_SUMMARY_HEADING);
      text(PRICE_COLUMN, BODY, 9, PRICE_X, FIRST_ROW, MUTED, 1.4);
      if (budgeted) text(BUDGET_COLUMN, BODY, 9, BUDGET_X, FIRST_ROW, MUTED, 1.4);
      return FIRST_ROW + 0.35;
    };
    y = top();
    for (const g of input.allowanceSummary) {
      if (y + 3 * LINE > LAST) y = top();
      text(g.category, HEAD, 12, MARGIN, y);
      y += LINE + 0.05;
      for (const item of g.items) {
        if (y + LINE > LAST) y = top();
        text(item.name, BODY, 10, MARGIN + 0.2, y, INK, NAME_W);
        // Prices in the sans face: its glyphs read back as the same text (the mono period does not).
        text(item.cents === null ? '—' : dollars(item.cents), HEAD, 10, PRICE_X, y, INK, 1.4);
        y += LINE;
      }
      const total = g.items.reduce((sum, i) => sum + (i.cents ?? 0), 0);
      // The total, and a budget's over or under line, stay on one page.
      if (y + (g.budgetCents === undefined ? 1 : 2) * LINE > LAST) y = top();
      text(TOTAL_COLUMN, HEAD, 10, MARGIN + 0.2, y, INK, NAME_W);
      text(dollars(total), HEAD, 10, PRICE_X, y, INK, 1.4);
      if (g.budgetCents !== undefined) {
        text(dollars(g.budgetCents), HEAD, 10, BUDGET_X, y, INK, 1.4);
        y += LINE;
        text(budgetLine(total, g.budgetCents), HEAD, 10, MARGIN + 0.2, y, INK, NAME_W);
      }
      y += LINE + 0.2;
    }
  }

  doc.end();
  return done;
}
