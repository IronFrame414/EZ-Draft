// EZD-1605 (AC-EZD-1605-1 "Add to catalog stays disabled until each amber and red field is confirmed"; S09 Controls
// "Field row: Name, Brand, Model, W x D x H, Finish, Price, Lead time, Category ... Each value is editable inline ...
// Every field must be confirmed by the user before save. Confidence dot per field", "Field rows: SKU, Cost, Sell price,
// Markup, Supplier, Rough-in, Cutout size, Spec sheet PDF, Allowance category, Texture/photo for rendering, Source URL",
// "Field rows for appliances"; Decisions 3 and 4; vault/build/assumptions/EZD-1605.md Settled rows): the Add product
// card's fields as the user edits and confirms them. Pure: no DOM, no React, no zod (the card is a lazy module).
// Green counts as confirmed; each amber and red field needs a tap on its dot or an edit; an empty field has no dot.
// Name and Category are required. Saving (Save to company library, Add to catalog, Add and place) is EZD-1606: it takes
// `newItem` of a draft that `canAdd` passes.
import { FIXTURE_KINDS, parseLength } from '@ezdraft/geometry';
import { formatInches, type ItemCategory, type ItemDetail, type ItemEdit } from '../../lib/catalog/catalog';
import {
  READ_ROWS,
  type CatalogRead,
  type ConfidenceLevel,
  type FieldConfidence,
  type ReadRow,
} from '../../lib/catalog/catalog-read';

// The typed fields. `size`, `roughIn` and `cutout` are lengths; `price` (the cost) and `markup` are numbers; the rest
// is free text (Settled "Field formats").
export const TEXT_FIELDS = [
  'name',
  'brand',
  'model',
  'size',
  'finish',
  'price',
  'leadTime',
  'subcategory',
  'sku',
  'markup',
  'supplier',
  'roughIn',
  'cutout',
  'allowanceCategory',
  'sourceUrl',
  'amps',
  // EZD-2179: a tile item's coverage per box, SF (09i Floor tile).
  'boxCoverage',
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export type Volts = '' | '120' | '240';
export type Utility = 'gas' | 'water' | 'drain';
export const UTILITIES: readonly Utility[] = ['gas', 'water', 'drain'];

export type FieldDraft = {
  // The read the card's fields came from; an item detail holds the item's id; null for an item typed by hand (EZD-1609).
  readId: string | null;
  values: Readonly<Record<TextField, string>>;
  category: ItemCategory | null;
  volts: Volts;
  utilities: Readonly<Record<Utility, boolean>>;
  specSheet: File | null;
  texture: File | null;
  // The read's level for each row it filled (green, amber, red).
  levels: Readonly<Partial<Record<ReadRow, ConfidenceLevel>>>;
  // Rows the user tapped or edited.
  confirmed: readonly ReadRow[];
  // Rows the user edited (the Price row drops "· list" once edited).
  edited: readonly ReadRow[];
};

// Dollars with cents ($1,250.00), as ProductCard's formatPrice.
export function moneyText(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const EMPTY_VALUES: Record<TextField, string> = Object.fromEntries(TEXT_FIELDS.map((f) => [f, ''])) as Record<
  TextField,
  string
>;

function sizeOf(width: number | null, depth: number | null, height: number | null): string {
  if (width === null && depth === null && height === null) return '';
  return [width, depth, height].map((v) => (v === null ? '—' : formatInches(v))).join(' × ');
}

/** The fields as the read filled them; nothing confirmed yet. */
export function initialDraft(read: CatalogRead): FieldDraft {
  const f = read.fields;
  const values: Record<TextField, string> = {
    ...EMPTY_VALUES,
    name: f.name ?? '',
    brand: f.brand ?? '',
    model: f.model ?? '',
    size: sizeOf(f.width, f.depth, f.height),
    finish: f.finish ?? '',
    price: read.pageCost === undefined || read.pageCost === null ? '' : moneyText(read.pageCost),
    leadTime: f.leadTime ?? '',
    subcategory: f.subcategory ?? '',
    sourceUrl: read.sourceUrl ?? '',
  };
  const draft: FieldDraft = {
    readId: read.id,
    values,
    category: f.category,
    volts: '',
    utilities: { gas: false, water: false, drain: false },
    specSheet: null,
    texture: null,
    levels: {},
    confirmed: [],
    edited: [],
  };
  const levels: Partial<Record<ReadRow, ConfidenceLevel>> = {};
  for (const row of READ_ROWS) {
    if (!rowHasValue(draft, row)) continue;
    // A filled row with no confidence counts as a guess (EZD-1603 card).
    levels[row] = read.confidence[row]?.level ?? 'guess';
  }
  return { ...draft, levels };
}

/** EZD-1609: the fields of an item typed by hand (the company catalog's Add product): all empty, nothing to confirm. */
export function blankDraft(): FieldDraft {
  return {
    readId: null,
    values: { ...EMPTY_VALUES },
    category: null,
    volts: '',
    utilities: { gas: false, water: false, drain: false },
    specSheet: null,
    texture: null,
    levels: {},
    confirmed: [],
    edited: [],
  };
}

/** True when the row holds a value. */
export function rowHasValue(draft: FieldDraft, row: ReadRow): boolean {
  if (row === 'category') return draft.category !== null;
  return draft.values[row].trim() !== '';
}

/** The row's dot: the read's level, or null for an empty row or one the read left empty. */
export function rowLevel(draft: FieldDraft, row: ReadRow): ConfidenceLevel | null {
  if (!rowHasValue(draft, row)) return null;
  return draft.levels[row] ?? null;
}

/** Green, tapped or edited. */
export function rowConfirmed(draft: FieldDraft, row: ReadRow): boolean {
  const level = rowLevel(draft, row);
  return level === null || level === 'high' || draft.confirmed.includes(row);
}

function withRow(list: readonly ReadRow[], row: ReadRow): readonly ReadRow[] {
  return list.includes(row) ? list : [...list, row];
}

/** A tap on the row's dot. */
export function confirmRow(draft: FieldDraft, row: ReadRow): FieldDraft {
  return { ...draft, confirmed: withRow(draft.confirmed, row) };
}

// The read row a typed field belongs to (the sub-category is part of the Category row).
function readRowOf(field: TextField): ReadRow | null {
  if (field === 'subcategory') return 'category';
  return (READ_ROWS as readonly string[]).includes(field) ? (field as ReadRow) : null;
}

/** An edit confirms the row it is on. */
export function editField(draft: FieldDraft, field: TextField, value: string): FieldDraft {
  const next = { ...draft, values: { ...draft.values, [field]: value } };
  const row = readRowOf(field);
  if (row === null) return next;
  return { ...next, confirmed: withRow(next.confirmed, row), edited: withRow(next.edited, row) };
}

/** A new category: the sub-category starts empty; the Category row is confirmed. */
export function editCategory(draft: FieldDraft, category: ItemCategory | null): FieldDraft {
  return {
    ...draft,
    category,
    values: category === draft.category ? draft.values : { ...draft.values, subcategory: '' },
    confirmed: withRow(draft.confirmed, 'category'),
    edited: withRow(draft.edited, 'category'),
  };
}

// Money visibility (S09 Permissions; Settled "Money rows for a member without the money switches").
export type MoneyView = { cost: boolean; sell: boolean };

/** The board rows shown: Price only with See company costs. */
export function visibleRows(money: MoneyView): readonly ReadRow[] {
  return READ_ROWS.filter((row) => row !== 'price' || money.cost);
}

/** Amber and red rows still waiting for a tap or an edit. */
export function rowsToConfirm(draft: FieldDraft, money: MoneyView): readonly ReadRow[] {
  return visibleRows(money).filter((row) => !rowConfirmed(draft, row));
}

// Lengths: Q-0561 formats, fractions to 1/16", decimal inches. "—" or nothing is an unknown part.
function lengths(text: string, count: number): (number | null)[] | null {
  const parts = text.split(/\s*[×xX*]\s*/);
  if (parts.length !== count) return null;
  const out: (number | null)[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (part === '' || part === '—' || part === '-') {
      out.push(null);
      continue;
    }
    const r = parseLength(part, 'positive');
    if (!r.ok) return null;
    out.push(r.inches);
  }
  return out;
}

/** W × D × H in inches, or null when the text is not three lengths. Empty text is three unknowns. */
export function parseSize(text: string): [number | null, number | null, number | null] | null {
  if (text.trim() === '') return [null, null, null];
  const v = lengths(text.trim(), 3);
  return v === null ? null : [v[0]!, v[1]!, v[2]!];
}

/** W × D (Rough-in, Cutout size), or null when the text is not two lengths. Empty text is two unknowns. */
export function parseTwo(text: string): [number | null, number | null] | null {
  if (text.trim() === '') return [null, null];
  const v = lengths(text.trim(), 2);
  return v === null ? null : [v[0]!, v[1]!];
}

/** A dollar amount in cents ("$1,250.00", "289", "289.5"), or null. */
export function parseMoneyCents(text: string): number | null {
  const m = /^\$?\s*((?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (m === null) return null;
  const dollars = Number(m[1]!.replace(/,/g, ''));
  const cents = m[2] === undefined ? 0 : Number(m[2].padEnd(2, '0'));
  return dollars * 100 + cents;
}

/** A markup percent ("35", "35%", "12.5"), not negative, or null. */
export function parseMarkup(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(text.trim());
  return m === null ? null : Number(m[1]);
}

/** Positive amps, or null. */
export function parseAmps(text: string): number | null {
  const m = /^(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (m === null) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}

/** S09 Decision 4: sell = cost × (1 + markup / 100), rounded half up to the cent. */
export function sellCents(costCents: number, markupPct: number): number {
  return Math.floor((costCents * (100 + markupPct)) / 100 + 0.5 + 1e-9);
}

/**
 * Lead time in days (Settled "Field formats"): the upper end of a range ("Ships in 2–4 days" → 4), weeks × 7,
 * "In stock" → 0, anything else null.
 */
export function leadDays(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (/\bin stock\b/.test(t)) return 0;
  const unit = '(?:business\\s+)?(days?|weeks?|wks?)\\b';
  const range = new RegExp(`(\\d+)\\s*(?:-|–|—|to)\\s*(\\d+)\\s*${unit}`).exec(t);
  if (range !== null) return Number(range[2]) * (range[3]!.startsWith('d') ? 1 : 7);
  const one = new RegExp(`(\\d+)\\s*${unit}`).exec(t);
  if (one !== null) return Number(one[1]) * (one[2]!.startsWith('d') ? 1 : 7);
  return null;
}

/** EZD-2179: coverage per box in SF, above 0 and up to 1,000, or null. */
export const BOX_COVERAGE_MAX_SQ_FT = 1000;
export function parseBoxCoverage(text: string): number | null {
  const n = parseAmps(text.replace(/,/g, ''));
  return n !== null && n <= BOX_COVERAGE_MAX_SQ_FT ? n : null;
}

export type FieldProblem = 'length' | 'money' | 'markup' | 'amps' | 'coverage';

/** Why a typed value cannot be saved, or null. Empty is fine (only Name and Category are required). */
export function fieldProblem(draft: FieldDraft, field: TextField): FieldProblem | null {
  const v = draft.values[field];
  if (v.trim() === '') return null;
  switch (field) {
    case 'size':
      return parseSize(v) === null ? 'length' : null;
    case 'roughIn':
    case 'cutout':
      return parseTwo(v) === null ? 'length' : null;
    case 'price':
      return parseMoneyCents(v) === null ? 'money' : null;
    case 'markup':
      return parseMarkup(v) === null ? 'markup' : null;
    case 'amps':
      return parseAmps(v) === null ? 'amps' : null;
    case 'boxCoverage':
      return parseBoxCoverage(v) === null ? 'coverage' : null;
    default:
      return null;
  }
}

/** Sell in cents, or null with no cost or no markup ("—"). */
export function draftSellCents(draft: FieldDraft): number | null {
  const cost = parseMoneyCents(draft.values.price);
  const markup = parseMarkup(draft.values.markup);
  return cost === null || markup === null ? null : sellCents(cost, markup);
}

// Settled "Appliance rows": Appliances, and Plumbing fixtures whose sub-category is a fixture kind.
const FIXTURE_KIND_SET: ReadonlySet<string> = new Set(FIXTURE_KINDS);
export function hasApplianceRows(category: ItemCategory | null, subcategory: string): boolean {
  if (category === 'appliances') return true;
  return category === 'plumbing_fixtures' && FIXTURE_KIND_SET.has(subcategory.trim());
}

// EZD-2179: the Coverage per box row is on Tile items only.
export function hasTileRows(category: ItemCategory | null): boolean {
  return category === 'tile';
}

// The fields a member can see and so can save.
function shownFields(draft: FieldDraft, money: MoneyView): TextField[] {
  return TEXT_FIELDS.filter((f) => {
    if (f === 'price') return money.cost;
    if (f === 'markup') return money.sell;
    if (f === 'amps') return hasApplianceRows(draft.category, draft.values.subcategory);
    if (f === 'boxCoverage') return hasTileRows(draft.category);
    return true;
  });
}

/** AC-EZD-1605-1: every amber and red row confirmed, Name and Category given, every typed value readable. */
export function canAdd(draft: FieldDraft, money: MoneyView): boolean {
  if (draft.values.name.trim() === '' || draft.category === null) return false;
  if (rowsToConfirm(draft, money).length > 0) return false;
  return shownFields(draft, money).every((f) => fieldProblem(draft, f) === null);
}

// What EZD-1606 saves to catalog_item (03c): dims in decimal inches, money in dollars. Money the member cannot see is
// absent (Settled "A read price the member cannot see is not saved"). install_specs holds Rough-in, Cutout size and
// the appliance ratings and utilities (Settled "Field formats", "Appliance rows").
export type InstallSpecs = {
  roughIn?: { width: number | null; depth: number | null };
  cutout?: { width: number | null; depth: number | null };
  volts?: 120 | 240;
  amps?: number;
  // EZD-2179: a tile item's SF per box.
  boxCoverage?: number;
  gas?: boolean;
  water?: boolean;
  drain?: boolean;
};

export type NewCatalogItem = {
  // null for an item typed by hand on the company catalog page (EZD-1609).
  readId: string | null;
  name: string;
  category: ItemCategory;
  subcategory: string | null;
  brand: string | null;
  model: string | null;
  sku: string | null;
  finish: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  unitCost?: number | null;
  markupPct?: number | null;
  sellPrice?: number | null;
  leadTimeText: string | null;
  leadTimeDays: number | null;
  supplier: string | null;
  allowanceCategory: string | null;
  sourceUrl: string | null;
  installSpecs: InstallSpecs;
  aiConfidence: Partial<Record<ReadRow, FieldConfidence>>;
  specSheet: File | null;
  texture: File | null;
};

const text = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/** The item to save, or null when `canAdd` fails. */
export function newItem(
  draft: FieldDraft,
  money: MoneyView,
  confidence: Partial<Record<ReadRow, FieldConfidence>>,
): NewCatalogItem | null {
  if (!canAdd(draft, money) || draft.category === null) return null;
  const v = draft.values;
  const [width, depth, height] = parseSize(v.size)!;
  const specs: InstallSpecs = {};
  const roughIn = parseTwo(v.roughIn)!;
  if (roughIn[0] !== null || roughIn[1] !== null) specs.roughIn = { width: roughIn[0], depth: roughIn[1] };
  const cutout = parseTwo(v.cutout)!;
  if (cutout[0] !== null || cutout[1] !== null) specs.cutout = { width: cutout[0], depth: cutout[1] };
  if (hasApplianceRows(draft.category, v.subcategory)) {
    if (draft.volts !== '') specs.volts = draft.volts === '120' ? 120 : 240;
    const amps = parseAmps(v.amps);
    if (amps !== null) specs.amps = amps;
    for (const u of UTILITIES) specs[u] = draft.utilities[u];
  }
  if (hasTileRows(draft.category)) {
    const coverage = parseBoxCoverage(v.boxCoverage);
    if (coverage !== null) specs.boxCoverage = coverage;
  }
  const item: NewCatalogItem = {
    readId: draft.readId,
    name: v.name.trim(),
    category: draft.category,
    subcategory: text(v.subcategory),
    brand: text(v.brand),
    model: text(v.model),
    sku: text(v.sku),
    finish: text(v.finish),
    width,
    depth,
    height,
    leadTimeText: text(v.leadTime),
    leadTimeDays: leadDays(v.leadTime),
    supplier: text(v.supplier),
    allowanceCategory: text(v.allowanceCategory),
    sourceUrl: text(v.sourceUrl),
    installSpecs: specs,
    aiConfidence: confidence,
    specSheet: draft.specSheet,
    texture: draft.texture,
  };
  const cost = parseMoneyCents(v.price);
  if (money.cost) item.unitCost = cost === null ? null : cost / 100;
  if (money.sell) {
    const markup = parseMarkup(v.markup);
    item.markupPct = markup;
    const sell = money.cost ? draftSellCents(draft) : null;
    item.sellPrice = sell === null ? null : sell / 100;
  }
  return item;
}

// EZD-1607 (S09 Decision 8 "Item detail uses the Add product card layout, filled in"; vault/build/assumptions/EZD-1607.md
// Settled "Item detail layout and edits"): the card's fields from a saved item. A saved item was confirmed when it was
// added, so every row counts as confirmed; the dots keep the saved confidence. The Price row is the saved cost, not a
// page's list price. Money rows follow what the route sent (`unitCost` with See company costs, `markupPct` with See sell
// prices).
function twoOf(v: unknown): string {
  if (typeof v !== 'object' || v === null) return '';
  const { width, depth } = v as { width?: unknown; depth?: unknown };
  const w = typeof width === 'number' ? width : null;
  const d = typeof depth === 'number' ? depth : null;
  if (w === null && d === null) return '';
  return [w, d].map((n) => (n === null ? '—' : formatInches(n))).join(' × ');
}

/** The money rows an item detail shows: what the route sent. */
export function detailMoney(item: ItemDetail): MoneyView {
  return { cost: item.unitCost !== undefined, sell: item.sellPrice !== undefined };
}

export function detailDraft(item: ItemDetail): FieldDraft {
  const specs = item.installSpecs;
  const values: Record<TextField, string> = {
    ...EMPTY_VALUES,
    name: item.name,
    brand: item.brand ?? '',
    model: item.model ?? '',
    size: sizeOf(item.width, item.depth, item.height),
    finish: item.finish ?? '',
    price: item.unitCost === undefined || item.unitCost === null ? '' : moneyText(item.unitCost),
    leadTime: item.leadTimeText ?? '',
    subcategory: item.subcategory ?? '',
    sku: item.sku ?? '',
    markup: item.markupPct === undefined || item.markupPct === null ? '' : String(item.markupPct),
    supplier: item.supplier ?? '',
    roughIn: twoOf(specs.roughIn),
    cutout: twoOf(specs.cutout),
    allowanceCategory: item.allowanceCategory ?? '',
    sourceUrl: item.sourceUrl ?? '',
    amps: typeof specs.amps === 'number' ? String(specs.amps) : '',
    boxCoverage: typeof specs.boxCoverage === 'number' ? String(specs.boxCoverage) : '',
  };
  const draft: FieldDraft = {
    readId: item.id,
    values,
    category: item.category,
    volts: specs.volts === 120 ? '120' : specs.volts === 240 ? '240' : '',
    utilities: { gas: specs.gas === true, water: specs.water === true, drain: specs.drain === true },
    specSheet: null,
    texture: null,
    levels: {},
    confirmed: [...READ_ROWS],
    edited: ['price'],
  };
  const levels: Partial<Record<ReadRow, ConfidenceLevel>> = {};
  for (const row of READ_ROWS) {
    const level = item.aiConfidence[row]?.level;
    if (level !== undefined && rowHasValue(draft, row)) levels[row] = level;
  }
  return { ...draft, levels };
}

/** The item detail's Save changes body, or null when the fields cannot be saved (as Add to catalog, `canAdd`). */
export function itemEdit(draft: FieldDraft, money: MoneyView): ItemEdit | null {
  const item = newItem(draft, money, {});
  if (item === null) return null;
  const {
    readId: _r,
    aiConfidence: _c,
    specSheet: _s,
    texture: _t,
    sellPrice: _p,
    ...edit
  } = item;
  void [_r, _c, _s, _t, _p];
  return edit;
}

// Values compared after the card's formats (specs as objects with any key order).
function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const ra = a as Record<string, unknown>;
    const rb = b as Record<string, unknown>;
    const ka = Object.keys(ra).filter((k) => ra[k] !== undefined).sort();
    const kb = Object.keys(rb).filter((k) => rb[k] !== undefined).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameValue(ra[k], rb[k]));
  }
  return a === b;
}

/**
 * Save changes' body: only the fields the user changed, judged against the saved item read through the same card
 * formats. So a field the card shows rounded (a length off the 1/16" grid), a lead time in days with no text, or spec
 * keys the card does not show are never written back unless their own row is edited. Null when the fields cannot be
 * saved; an empty object when nothing changed.
 */
export function changedEdit(item: ItemDetail, draft: FieldDraft): ItemEdit | null {
  const money = detailMoney(item);
  const next = itemEdit(draft, money);
  if (next === null) return null;
  const before = itemEdit(detailDraft(item), money);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    if (before !== null && sameValue((before as Record<string, unknown>)[key], value)) continue;
    out[key] = value;
  }
  // Lead time text and days travel together (days are read from the text).
  if ('leadTimeText' in out || 'leadTimeDays' in out) {
    out.leadTimeText = next.leadTimeText;
    out.leadTimeDays = next.leadTimeDays;
  }
  return out as ItemEdit;
}
