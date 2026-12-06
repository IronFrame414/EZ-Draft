// EZD-919 (S12 Controls "Comparison table: Code, Width, Face, Finish, Order line | Inspector | 2020 report vs Plan with
// check per row | Mismatch rows marked"; S12 Validation "Plan vs report compare on code, width, face, finish"; Decisions
// 9 "Neither source wins automatically. A difference shows as a mismatch until the user picks Update plan to match or
// Keep plan, flag to supplier"; vault/build/assumptions/EZD-919.md Settled "Comparison rows", "A report line pair"):
// a tag's order line against its linked plan box, shared by the server and the browser. Pure: no React, no DOM.
import type { PlanBox, SupplierPlan, SupplierTag, TagStatus } from './tags';

/** The 1/64" comparison tolerance of 03g (packages/geometry tolerance.ts), for widths. */
export const WIDTH_TOLERANCE_IN = 1 / 64;

/** One confirmed line of a supplier order report (order_line, EZD-916). Width in inches; null when not given. */
export type OrderLine = {
  id: string;
  sourceFileId: string;
  lineNo: number;
  code: string;
  width: number | null;
  face: string | null;
  finish: string | null;
};

// The EZD-402 face layouts a report's face text can name (cabinet.ts CABINET_FACE_LAYOUTS).
export const FACE_LAYOUTS = [
  'door_1',
  'doors_2',
  'drawer_door_1',
  'drawer_doors_2',
  'false_drawer_door_1',
  'false_drawer_doors_2',
  'drawers_2',
  'drawers_3',
  'drawers_4',
  'open',
  'panel',
] as const;
export type FaceLayout = (typeof FACE_LAYOUTS)[number];

// Report face text, lower case with spaces squeezed and "+" spaced, to the layout it names (Settled "Comparison rows":
// "FD + 2 doors" → false_drawer_doors_2, "2 doors" → doors_2).
const FACE_TEXT: Record<string, FaceLayout> = {
  door: 'door_1',
  '1 door': 'door_1',
  '2 doors': 'doors_2',
  'drawer + door': 'drawer_door_1',
  'drawer + 1 door': 'drawer_door_1',
  '1 drawer + 1 door': 'drawer_door_1',
  'drawer + 2 doors': 'drawer_doors_2',
  '1 drawer + 2 doors': 'drawer_doors_2',
  'fd + door': 'false_drawer_door_1',
  'fd + 1 door': 'false_drawer_door_1',
  'false drawer + door': 'false_drawer_door_1',
  'false drawer + 1 door': 'false_drawer_door_1',
  'fd + 2 doors': 'false_drawer_doors_2',
  'false drawer + 2 doors': 'false_drawer_doors_2',
  '2 drawers': 'drawers_2',
  '3 drawers': 'drawers_3',
  '4 drawers': 'drawers_4',
  open: 'open',
  panel: 'panel',
};

/** The layout a report's face text names, or null when it names none this table knows. */
export function faceLayoutOf(text: string | null): FaceLayout | null {
  if (text === null) return null;
  const key = text.toLowerCase().replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ').trim();
  return FACE_TEXT[key] ?? null;
}

export const isFaceLayout = (v: unknown): v is FaceLayout =>
  typeof v === 'string' && (FACE_LAYOUTS as readonly string[]).includes(v);

/** Finish text as compared: case and spaces ignored (Settled "Comparison rows"). */
const finishKey = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** A filler line: an order line whose code is F then a width (F3). */
export const isFillerCode = (code: string): boolean => /^F\d+(?:\.\d+)?$/i.test(code.trim());

/**
 * The tag's filler line (Settled "A report line pair"): the line of the same report whose number directly follows the
 * tag's line, when its code is a filler code. Null otherwise, and for a tag line that is itself a filler.
 */
export function fillerLineOf(line: OrderLine | null, lines: readonly OrderLine[]): OrderLine | null {
  if (line === null || isFillerCode(line.code)) return null;
  const next = lines.find((l) => l.sourceFileId === line.sourceFileId && l.lineNo === line.lineNo + 1);
  return next !== undefined && isFillerCode(next.code) ? next : null;
}

/** A filler line's width: its own width, else the number its code names (F3 is 3"). */
export function fillerWidth(line: OrderLine): number {
  if (line.width !== null) return line.width;
  return Number(/^F(\d+(?:\.\d+)?)$/i.exec(line.code.trim())?.[1] ?? 0);
}

export type CompareKey = 'code' | 'width' | 'face' | 'finish' | 'order_line';

/**
 * One row of the comparison table. `report` and `plan` are the values as data (codes, inches, face layouts or face
 * text, finish text, the line number); the screen formats them. `ok` is null when the row is not compared (a value
 * missing on the report side, an unmapped face, the order line row).
 */
export type CompareRow =
  | { key: 'code'; report: string; plan: string | null; ok: boolean | null }
  | { key: 'width'; report: number | null; plan: number | null; ok: boolean | null }
  | {
      key: 'face';
      report: FaceLayout | null;
      reportText: string | null;
      plan: string | null;
      ok: boolean | null;
    }
  | { key: 'finish'; report: string | null; plan: string | null; ok: boolean | null }
  | { key: 'order_line'; report: number | null; plan: null; ok: null };

export type Comparison = {
  rows: CompareRow[];
  // Any compared row differs, or the tag's code has no box in the plan.
  mismatch: boolean;
  line: OrderLine | null;
  filler: OrderLine | null;
  // The plan box's code alone and, when the member after it pairs with the filler line, that filler's width (the
  // mismatch row writes a filler as '3" filler', board S12).
  planBoxCode: string | null;
  planFillerWidth: number | null;
  // The report's widths (line plus filler) add up to the box's width: "same 21" overall" (board S12).
  sameOverall: boolean;
};

/**
 * A linked box in its row: the box and the member right after it (a filler drawn after a box that Update plan to match
 * gave a filler, Settled "A report line pair"), or null at the row's end.
 */
export type PlanSlot = { box: PlanBox; next: PlanBox | null };

/**
 * The comparison of a tag's order line (and its filler line) against the tag's linked box (Settled "Comparison rows").
 * A report pair "B18 + F3" compares with the box and, when the member after the box is a filler with the filler line's
 * code, that filler too. Without an order line the code row compares the tag's code and the other rows are not
 * compared. A tag with no box compares nothing; a not-in-plan tag is a mismatch (its code has no box).
 */
export function compareTag(
  tag: SupplierTag,
  line: OrderLine | null,
  lines: readonly OrderLine[],
  slot: PlanSlot | null,
): Comparison {
  const filler = fillerLineOf(line, lines);
  const code = line?.code ?? tag.code;
  const reportCode = filler === null ? code : `${code} + ${filler.code}`;
  const reportWidth =
    line === null || line.width === null ? null : line.width + (filler === null ? 0 : fillerWidth(filler));
  const plan = slot?.box ?? null;
  const next = slot?.next ?? null;
  const planFiller =
    filler !== null && next !== null && !next.isBox && same(next.code, filler.code) ? next : null;
  const planCode = plan === null ? null : planFiller === null ? plan.code : `${plan.code} + ${planFiller.code}`;
  const planWidth = plan === null ? null : plan.width + (planFiller === null ? 0 : planFiller.width);
  const codeOk =
    plan === null ? null : same(code, plan.code) && (filler === null) === (planFiller === null);
  const widthOk =
    planWidth === null || reportWidth === null ? null : Math.abs(reportWidth - planWidth) <= WIDTH_TOLERANCE_IN;
  const face = faceLayoutOf(line?.face ?? null);
  const planFace = plan?.faceLayout ?? null;
  const faceOk = plan === null || face === null ? null : face === planFace;
  const finish = line?.finish ?? null;
  const planFinish = plan?.finish ?? null;
  const finishOk =
    plan === null || finish === null ? null : planFinish !== null && finishKey(finish) === finishKey(planFinish);
  const rows: CompareRow[] = [
    { key: 'code', report: reportCode, plan: planCode, ok: codeOk },
    { key: 'width', report: reportWidth, plan: planWidth, ok: widthOk },
    { key: 'face', report: face, reportText: line?.face ?? null, plan: planFace, ok: faceOk },
    { key: 'finish', report: finish, plan: planFinish, ok: finishOk },
    { key: 'order_line', report: line?.lineNo ?? null, plan: null, ok: null },
  ];
  const differs = rows.some((r) => r.ok === false);
  return {
    rows,
    mismatch: tag.status === 'not_in_plan' || differs,
    line,
    filler,
    planBoxCode: plan?.code ?? null,
    planFillerWidth: planFiller?.width ?? null,
    sameOverall: filler !== null && planFiller === null && widthOk === true,
  };
}

const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** What the screen knows about the tags of one supplier file beyond the tags themselves (GET supplier-tags). */
export type CompareData = {
  // The project's order lines, report by report in line order.
  lines: OrderLine[];
  // Each tag's order line id, by tag id (only tags that matched a line).
  tagLines: Record<string, string>;
  // When each flagged tag was flagged to the supplier (ISO time of its latest flag), by tag id.
  flags: Record<string, string>;
  // Whether the supplier file has a supplier contact email (Flag needs one).
  supplierEmail: boolean;
};

export const NO_COMPARE_DATA: CompareData = { lines: [], tagLines: {}, flags: {}, supplierEmail: false };

/** The order line of a tag, or null. */
export function tagLine(tag: SupplierTag, data: CompareData): OrderLine | null {
  const id = data.tagLines[tag.id];
  if (id === undefined) return null;
  return data.lines.find((l) => l.id === id) ?? null;
}

/** The box a tag is linked to in the plan, with the member after it, or null. */
export function tagBox(tag: SupplierTag, boxes: ReadonlyMap<string, PlanSlot>): PlanSlot | null {
  return tag.boxId === null ? null : (boxes.get(tag.boxId.toLowerCase()) ?? null);
}

/**
 * The open mismatches of a file, in tag order (Decisions 9; Settled "Review pill"): tags whose comparison differs and
 * tags not in the plan, less the tags kept by Keep plan, flag to supplier. An unlinked tag compares nothing yet.
 */
export function openMismatches(
  tags: readonly SupplierTag[],
  data: CompareData,
  boxes: ReadonlyMap<string, PlanSlot>,
): { tag: SupplierTag; comparison: Comparison }[] {
  const out: { tag: SupplierTag; comparison: Comparison }[] = [];
  for (const tag of tags) {
    if (data.flags[tag.id] !== undefined) continue;
    if (tag.status === 'unlinked') continue;
    const comparison = compareTag(tag, tagLine(tag, data), data.lines, tagBox(tag, boxes));
    if (comparison.mismatch) out.push({ tag, comparison });
  }
  return out;
}

export type PlanCallout = { report: string; plan: string };

/**
 * The plan card's mismatch callouts (S12 Controls "Mismatch callout on plan"; board S12 "2020: B18 + F3" over "plan:
 * B21"): for each open mismatch with a plan box, the report code(s) and the plan code(s), by box id in lower case.
 */
export function planCallouts(
  mismatches: readonly { tag: SupplierTag; comparison: Comparison }[],
): Map<string, PlanCallout> {
  const out = new Map<string, PlanCallout>();
  for (const m of mismatches) {
    const code = m.comparison.rows[0];
    if (m.tag.boxId === null || m.tag.boxId === undefined || code?.key !== 'code' || code.plan === null) continue;
    out.set(m.tag.boxId.toLowerCase(), { report: code.report, plan: code.plan });
  }
  return out;
}

/** Every member of the plan by id in lower case, with the member after it in its row. */
export function planBoxes(plan: SupplierPlan): Map<string, PlanSlot> {
  const out = new Map<string, PlanSlot>();
  for (const run of plan.runs) {
    for (const row of ['base', 'upper'] as const) {
      const members = run.boxes.filter((b) => b.row === row).sort((x, y) => x.x - y.x);
      members.forEach((b, i) => out.set(b.id.toLowerCase(), { box: b, next: members[i + 1] ?? null }));
    }
  }
  return out;
}

/**
 * The status the screen shows for a tag (Decisions 9): a tag linked by code whose order line differs from its box on
 * width, face or finish shows as a mismatch until it is resolved; a kept (flagged) tag keeps its stored status.
 */
export function shownStatus(
  tag: SupplierTag,
  data: CompareData,
  boxes: ReadonlyMap<string, PlanSlot>,
): TagStatus {
  if (tag.status !== 'linked' || data.flags[tag.id] !== undefined) return tag.status;
  return compareTag(tag, tagLine(tag, data), data.lines, tagBox(tag, boxes)).mismatch ? 'mismatch' : 'linked';
}

/**
 * A length as the screen shows it: whole inches and a reduced fraction to 1/16" (03g), without the inch mark ("34 1/2").
 * The same rule as lib/catalog/catalog.ts formatInches, kept here so the supplier page does not load the catalog's
 * messages.
 */
export function inchesText(inches: number): string {
  const sixteenths = Math.round(inches * 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths - whole * 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  if (num === 0) return `${whole}`;
  return whole === 0 ? `${num}/${den}` : `${whole} ${num}/${den}`;
}
