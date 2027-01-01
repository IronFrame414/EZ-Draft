// EZD-1202 (S18 Layout, States; vault/build/assumptions/EZD-1202.md Settled rows "Where the page and its data come
// from", "Version label", "Expiring banner day count"): the client page's data, as the server sends it to the page
// and GET /api/c/[token] answers it, and the pure helpers that turn it into the header label and the banner. No
// cost data: the field list is fixed here and nothing else is sent. Imports nothing heavy (client entry, 200 KB).
import type { MessageParams } from '../../lib/messages/types';

export type ClientPageView = {
  company: string;
  contact: { phone: string; email: string };
  project: { name: string; type: string };
  // R24 #26, S18 Decision 4: "Version N" before Rev 0; a client send numbered after Rev 0 is "Rev N" (EZD-719).
  version: { kind: 'version' | 'rev'; no: number; sentAt: string };
  expiresAt: string;
  // The company's Share link reminder lead (Defaults, registry default 7 days).
  reminderLeadDays: number;
  // The send went out with a sheet set and its sheet images job (Plans tab, EZD-2032); false for a Share from another
  // tab and for a send made before EZD-2032.
  sharesSheets: boolean;
  // EZD-1208 (S18 Selections rows; S18b Decision 3; assumptions EZD-1208 Settled "Which offers a send carries"): the
  // offers frozen on the send, in the contractor's order; the client's current choice per offer id; and whether the
  // send is approved (choices read-only, S18b States).
  offers: ClientOffer[];
  selections: Record<string, string>;
  selectionsLocked: boolean;
  // EZD-1215 (assumptions EZD-1215 Settled "What is stored on sent_package"): the sheet numbers the contractor ticked,
  // in set order; absent for a send without the list (a Share from another tab, or a send made before EZD-1215).
  sheets?: string[];
  // EZD-1211 (S18 States "Approved", "New version sent"): this send's approval record, absent until the client
  // approves; and when an earlier client send of the project was approved, when (the newest such approval).
  approval?: ClientApproval;
  earlierApprovedAt?: string;
  // EZD-1206 (S18 "Option group ... with A/B/C cards"; assumptions EZD-1206 Settled "No cost data"): the send's option
  // groups; absent for a send without any.
  optionGroups?: ClientOptionGroup[];
};

// EZD-1206 (assumptions EZD-1206 Settled "No cost data", "The 3D layout snapshot per option"): what the page shows of
// an option: label, name, card spec line, and its 400 px snapshot (`thumb`) and 1600 px snapshot (`src`) as signed
// links, null when a file cannot be signed. `chosen` is the client's chosen option id (EZD-1207). Nothing else.
export type ClientOption = {
  optionId: string;
  label: string;
  name: string;
  spec: string | null;
  thumb: string | null;
  src: string | null;
};
// EZD-1207: `offerId` is the group's option_group offer, which the client's choice is posted with.
export type ClientOptionGroup = {
  groupId: string;
  offerId: string;
  name: string;
  chosen: string | null;
  options: ClientOption[];
};

/** The raw option groups (client_option_groups) with only the listed fields; the snapshot paths are kept for signing. */
export type RawClientOption = Omit<ClientOption, 'thumb' | 'src'> & { thumbPath: string | null; fullPath: string | null };
export type RawClientOptionGroup = Omit<ClientOptionGroup, 'options'> & { options: RawClientOption[] };

export function toClientOptionGroups(raw: unknown): RawClientOptionGroup[] {
  const groups = (raw as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return [];
  const out: RawClientOptionGroup[] = [];
  for (const g of groups as unknown[]) {
    if (g === null || typeof g !== 'object') continue;
    const r = g as Record<string, unknown>;
    const groupId = typeof r.groupId === 'string' && UUID.test(r.groupId) ? r.groupId : null;
    const offerId = typeof r.offerId === 'string' && UUID.test(r.offerId) ? r.offerId : null;
    const name = text(r.groupName, 200);
    if (!groupId || !offerId || !name || !Array.isArray(r.options)) continue;
    const options: RawClientOption[] = [];
    for (const o of r.options as unknown[]) {
      if (o === null || typeof o !== 'object') continue;
      const q = o as Record<string, unknown>;
      const optionId = typeof q.optionId === 'string' && UUID.test(q.optionId) ? q.optionId : null;
      const label = q.label === 'A' || q.label === 'B' || q.label === 'C' ? q.label : null;
      const optionName = text(q.name, 200);
      if (!optionId || !label || !optionName) continue;
      options.push({
        optionId,
        label,
        name: optionName,
        spec: text(q.spec, 200),
        thumbPath: text(q.thumb, 300),
        fullPath: text(q.full, 300),
      });
    }
    const chosen = typeof r.chosen === 'string' && options.some((o) => o.optionId === r.chosen) ? r.chosen : null;
    if (options.length > 0) out.push({ groupId, offerId, name, chosen, options });
  }
  return out;
}

// EZD-1211 (assumptions EZD-1211 Settled "Approved state and confirmation"): what the page shows of an approval: the
// signer, the time and the device's time zone at approval, and each offer of the send with the chosen item or null
// (still open). No email, IP or signature.
export type ClientApprovalItem = { label: string; choice: string | null };
export type ClientApproval = { printedName: string; approvedAt: string; timeZone: string; items: ClientApprovalItem[] };

// One choice of an offer. No cost or sell field: only an edge choice carries its price difference as a total (S18b
// Decision 2), in dollars.
export type ClientChoice = {
  key: string;
  label: string;
  brand?: string;
  finish?: string;
  priceDeltaTotal?: number;
  // EZD-1209: an edge choice's section drawing (the company's edge_profile section_svg for the choice key), shown
  // only as an image.
  sectionSvg?: string;
};

// EZD-1209 (S18b Layout "material line", "cross-section card", "Mini plan"; assumptions EZD-1209 Settled "Cross-section,
// material line and mini plan"): the top an edge offer applies to, from the sent version's model, worked out on the
// server so the page loads no editor code. `thicknessCm` and `overhang` are display text ("3", "1 1/2"), `exposedLf`
// the exposed edge length rounded to the whole foot, and `plan` the mini plan's path data in a `width` × `height` box:
// the top's outline and its exposed edges.
export type ClientEdgeTop = {
  materialName: string | null;
  thicknessCm: string;
  overhang: string;
  exposedLf: number;
  plan: { width: number; height: number; outline: string; exposed: string };
};

export type ClientOffer = {
  offerId: string;
  kind: 'edge_profile' | 'finish';
  label: string;
  choices: ClientChoice[];
  // EZD-1209: an edge offer's top; absent when the sent model has no such top.
  top?: ClientEdgeTop;
};

// EZD-2032 (AC-EZD-2032-2, -3): one sheet of the sent set on the Plans tab, its image (2400 px on the long side) and
// strip thumbnail (400 px) as signed links of at most SIGNED_DOWNLOAD_SECONDS.
export type ClientSheetView = {
  number: string;
  title: string;
  src: string;
  width: number;
  height: number;
  thumb: { src: string; width: number; height: number };
};

// The Plans tab: none (no tab), preparing ("Preparing sheets…" until the images exist), or the sheets in set order.
export type ClientPlansView =
  | { state: 'none' }
  | { state: 'preparing' }
  | { state: 'ready'; sheets: ClientSheetView[] };

export type ClientSheetsResult =
  | { status: 'active'; plans: ClientPlansView }
  | { status: 'expired'; company: string }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export type ClientPageResult =
  | { status: 'active'; page: ClientPageView }
  | { status: 'expired'; company: string }
  | { status: 'not_found' }
  | { status: 'unavailable' };

/** "Sep 26": en-US short month and day, in the viewer's time zone (undefined: the device's). */
export function shortDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(new Date(iso));
}

/** The header's version label: "Version N · sent {Mon D}" or "Rev N · sent {Mon D}" (board S18Client). */
export function versionLabel(
  version: ClientPageView['version'],
  timeZone?: string,
): { key: 'client.version_sent' | 'client.rev_sent'; params: MessageParams } {
  return {
    key: version.kind === 'rev' ? 'client.rev_sent' : 'client.version_sent',
    params: { n: version.no, date: shortDate(version.sentAt, timeZone) },
  };
}

const DAY_MS = 86_400_000;

/** S18 States "Expiring soon": whole days left, rounded up; shown when that is at most the reminder lead. */
export function expiringBanner(
  expiresAt: string,
  reminderLeadDays: number,
  now: Date,
): { key: 'client.expiring'; params: MessageParams } | null {
  const left = Date.parse(expiresAt) - now.getTime();
  if (!(left > 0)) return null;
  const n = Math.ceil(left / DAY_MS);
  if (n > reminderLeadDays) return null;
  return { key: 'client.expiring', params: { count: n } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() !== '' && v.length <= max ? v : null;
}

/**
 * EZD-1208: the send's frozen offers (sent_package.shared.offers) as the page shows them. Only the listed fields
 * pass; option groups are the S18 option cards, not Selections rows; an offer or choice that is not well formed is
 * dropped. An edge choice keeps its price difference total; a finish choice never carries one.
 */
export function toClientOffers(raw: unknown): ClientOffer[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientOffer[] = [];
  for (const o of raw as unknown[]) {
    if (o === null || typeof o !== 'object') continue;
    const r = o as Record<string, unknown>;
    const kind = r.kind === 'edge_profile' || r.kind === 'finish' ? r.kind : null;
    const offerId = typeof r.offerId === 'string' && UUID.test(r.offerId) ? r.offerId : null;
    const label = text(r.label, 100);
    if (!kind || !offerId || !label || !Array.isArray(r.choices)) continue;
    const choices: ClientChoice[] = [];
    for (const c of r.choices as unknown[]) {
      if (c === null || typeof c !== 'object') continue;
      const q = c as Record<string, unknown>;
      const key = text(q.key, 100);
      const name = text(q.label, 200);
      if (!key || !name || choices.some((x) => x.key === key)) continue;
      const choice: ClientChoice = { key, label: name };
      const brand = text(q.brand, 100);
      const finish = text(q.finish, 100);
      if (brand) choice.brand = brand;
      if (finish) choice.finish = finish;
      if (kind === 'edge_profile' && typeof q.priceDeltaTotal === 'number' && Number.isFinite(q.priceDeltaTotal)) {
        choice.priceDeltaTotal = q.priceDeltaTotal;
      }
      choices.push(choice);
    }
    if (choices.length > 0) out.push({ offerId, kind, label, choices });
  }
  return out;
}

/** EZD-1215: the ticked sheet numbers (sent_package.shared.sheets), keeping only short strings; null without a list. */
export function toClientSheetNumbers(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  return (raw as unknown[]).filter((n): n is string => typeof n === 'string' && text(n, 20) !== null);
}

/** The client's current choice per offer id, keeping only string values. */
export function toClientSelections(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

/**
 * The choice a Selections row shows: the client's choice when it is one of the offer's; a one-item finish offer
 * shows that item as chosen (assumptions EZD-1208 Settled "Selections card and steps"); otherwise none ("Choose").
 */
export function chosenChoice(offer: ClientOffer, selections: Record<string, string>): ClientChoice | null {
  const key = selections[offer.offerId];
  const hit = key === undefined ? undefined : offer.choices.find((c) => c.key === key);
  if (hit) return hit;
  if (offer.kind === 'finish' && offer.choices.length === 1) return offer.choices[0] ?? null;
  return null;
}

/** A one-item finish offer has nothing to choose: its row opens no step. */
export function isFixedOffer(offer: ClientOffer): boolean {
  return offer.kind === 'finish' && offer.choices.length === 1;
}

/** "Your kitchen selections" (kitchen), "Your bath selections" (bath), else "Your selections". */
export function selectionsTitleKey(
  projectType: string,
): 'client.selections_title.kitchen' | 'client.selections_title.bath' | 'client.selections_title.other' {
  if (projectType === 'kitchen') return 'client.selections_title.kitchen';
  if (projectType === 'bath') return 'client.selections_title.bath';
  return 'client.selections_title.other';
}

/** The step header's second line: "{Company} · {project name} · {Version N or Rev N}". */
export function stepSubtitle(page: Pick<ClientPageView, 'company' | 'project' | 'version'>): {
  key: 'client.step_subtitle.version' | 'client.step_subtitle.rev';
  params: MessageParams;
} {
  return {
    key: page.version.kind === 'rev' ? 'client.step_subtitle.rev' : 'client.step_subtitle.version',
    params: { company: page.company, project: page.project.name, n: page.version.no },
  };
}

/**
 * After Choose on step `index` (0-based): the next offer's step, or null for back to the page after the last. A
 * one-item finish offer has no step to stop on (nothing to choose), so it is passed over.
 */
export function nextStep(index: number, offers: readonly ClientOffer[]): number | null {
  for (let i = index + 1; i < offers.length; i += 1) {
    const offer = offers[i];
    if (offer && !isFixedOffer(offer)) return i;
  }
  return null;
}

/** An edge choice's price difference as a whole-dollar-and-cents total: "Included" at 0, else "+$1,234.50". */
export function priceDeltaLabel(total: number): { key: 'client.included' } | { key: 'client.price_total'; params: MessageParams } {
  if (total <= 0) return { key: 'client.included' };
  const amount = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: Number.isInteger(total) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(total);
  return { key: 'client.price_total', params: { amount } };
}

// EZD-1210 (S18 Signature card; assumptions EZD-1210 Settled "Signature pad and caption", "Open items note").

/** "Oct 11, 2026": en-US short month, day and year, in the viewer's time zone (undefined: the device's). */
export function longDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(
    new Date(iso),
  );
}

/** The labels of the send's offers with no choice yet, in the send's order (S18 Open items note "Still open: …"). */
export function openItems(offers: readonly ClientOffer[], selections: Record<string, string>): string[] {
  return offers.filter((o) => chosenChoice(o, selections) === null).map((o) => o.label);
}

/**
 * The caption under the pad: "{name} · {Mon D, YYYY} · approving Version N" (board S18Client). The name is the typed
 * printed name, or the customer's name until one is typed; null while there is neither.
 */
export function signatureCaption(
  printedName: string,
  customerName: string,
  version: ClientPageView['version'],
  nowIso: string,
  timeZone?: string,
): {
  key: 'client.signature_caption.version' | 'client.signature_caption.rev';
  params: MessageParams;
} | null {
  const name = printedName.trim() !== '' ? printedName.trim() : customerName.trim();
  if (name === '') return null;
  return {
    key: version.kind === 'rev' ? 'client.signature_caption.rev' : 'client.signature_caption.version',
    params: { name, date: longDate(nowIso, timeZone), n: version.no },
  };
}

// EZD-1211 (S18 Approve; S18 Decision 1; assumptions EZD-1211 Settled "Approve conditions", "Approved state and
// confirmation").

/** The approval record as the database answers it (`tz` there), keeping only the listed fields; null when not one. */
export function toClientApproval(raw: unknown): ClientApproval | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const printedName = text(r.printedName, 200);
  const tz = typeof r.timeZone === 'string' ? r.timeZone : r.tz;
  if (!printedName || typeof r.approvedAt !== 'string' || Number.isNaN(Date.parse(r.approvedAt))) return null;
  const items: ClientApprovalItem[] = [];
  for (const i of Array.isArray(r.items) ? (r.items as unknown[]) : []) {
    if (i === null || typeof i !== 'object') continue;
    const q = i as Record<string, unknown>;
    const label = text(q.label, 100);
    if (!label) continue;
    items.push({ label, choice: text(q.choice, 200) });
  }
  return {
    printedName,
    approvedAt: r.approvedAt,
    timeZone: typeof tz === 'string' && tz !== '' ? tz : 'America/New_York',
    items,
  };
}

/**
 * Approve is enabled when the email is verified, a printed name is typed (1 to 200 characters after trimming), the
 * signature has at least one stroke, and at least one offer is chosen. A send with no offers needs only the first
 * three. Choosing alone is never approval.
 */
export function canApprove(o: {
  verified: boolean;
  printedName: string;
  strokes: number;
  offers: readonly ClientOffer[];
  selections: Record<string, string>;
}): boolean {
  const name = o.printedName.trim();
  if (!o.verified || name.length < 1 || name.length > 200 || o.strokes < 1) return false;
  return o.offers.length === 0 || o.offers.some((offer) => chosenChoice(offer, o.selections) !== null);
}

/** An approval's chosen items and the labels still open, each in the send's order. */
export function approvalLists(approval: ClientApproval): { chosen: { label: string; choice: string }[]; open: string[] } {
  const chosen: { label: string; choice: string }[] = [];
  const open: string[] = [];
  for (const i of approval.items) {
    if (i.choice === null) open.push(i.label);
    else chosen.push({ label: i.label, choice: i.choice });
  }
  return { chosen, open };
}

// EZD-1203 (S18 Render gallery swipe / dots, Before/after slider; vault/build/assumptions/EZD-1203.md Settled rows
// "Which renders the gallery shows", "Where the client-ready list comes from", "Image sizes and links", "Order, swipe
// and dots"): one slide of the render card. `src` is the signed 1600 px preview, `thumb` the signed 400 px thumb and
// `before` the signed site photo display copy, or null for a render from a camera view (no slider). Signed links live
// at most SIGNED_DOWNLOAD_SECONDS. No cost, instructions or people.
export type ClientRenderView = {
  id: string;
  /** Stored without its hyphen (K01). */
  code: string | null;
  name: string | null;
  src: string;
  thumb: string;
  before: string | null;
  designOptionId: string | null;
  cameraViewId: string | null;
  sitePhotoId: string | null;
  /** EZD-3146: the model was edited after this render was requested; the slide shows "Out of date". */
  outOfDate?: boolean;
};

export type ClientRendersResult =
  | { status: 'active'; renders: ClientRenderView[] }
  | { status: 'expired'; company: string }
  | { status: 'not_found' }
  | { status: 'unavailable' };

/** The S08b code as shown: K01 becomes "K-01". */
export function renderCodeLabel(code: string | null): string | null {
  return code !== null && /^[A-Z][0-9]{2}$/.test(code) ? `${code[0]}-${code.slice(1)}` : null;
}

/** Settled "Order, swipe and dots": code order (room letter, then number); a render without a code goes last. */
export function byRenderCode<T extends { code: string | null }>(renders: readonly T[]): T[] {
  return renders
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      if (a.r.code === b.r.code) return a.i - b.i;
      if (a.r.code === null) return 1;
      if (b.r.code === null) return -1;
      return a.r.code < b.r.code ? -1 : 1;
    })
    .map((x) => x.r);
}

/** Settled "Before/after slider": the handle starts at the middle. */
export const SLIDER_START = 50;
/** Settled "Before/after slider": an arrow key moves the handle 5%. */
export const SLIDER_STEP = 5;

/** The handle's position after a key, 0 to 100; null for a key the slider does not take. */
export function sliderKey(pos: number, key: string): number | null {
  const clamp = (v: number) => Math.min(100, Math.max(0, v));
  if (key === 'ArrowLeft' || key === 'ArrowDown') return clamp(pos - SLIDER_STEP);
  if (key === 'ArrowRight' || key === 'ArrowUp') return clamp(pos + SLIDER_STEP);
  if (key === 'Home') return 0;
  if (key === 'End') return 100;
  return null;
}

/** The handle's position for a pointer at `x` across a box from `left` that is `width` wide, 0 to 100. */
export function sliderAt(x: number, left: number, width: number): number {
  if (!(width > 0)) return SLIDER_START;
  return Math.min(100, Math.max(0, ((x - left) / width) * 100));
}

/** A swipe of at least this many pixels moves one slide. */
export const SWIPE_PX = 40;

/** Settled "Order, swipe and dots": a swipe moves one slide; left is the next one. Stays within the slides. */
export function slideAfterSwipe(index: number, dx: number, count: number): number {
  if (Math.abs(dx) < SWIPE_PX) return index;
  const next = dx < 0 ? index + 1 : index - 1;
  return Math.min(count - 1, Math.max(0, next));
}

// EZD-1204 (S18 Comment pin, Comment list item; S08b Decision 4; Q-0783; vault/build/assumptions/EZD-1204.md Settled
// "What the client sees", "Pin numbers on the client page"): one comment the client page shows, as
// public.client_comments returns it. A top-level pin has x and y (fractions 0-1 of the shown image) and no parentId;
// a reply has a parentId and no pin. byClient: written through the link (shown as "You"); otherwise a staff reply,
// named by the member's first name.
export type ClientComment = {
  id: string;
  parentId: string | null;
  renderId: string | null;
  sheet: string | null;
  x: number | null;
  y: number | null;
  text: string;
  /** EZD-1216: the client's pen strokes on the target, or none. */
  strokes?: import('./pen').Stroke[] | null;
  byClient: boolean;
  name: string;
  resolved: boolean;
  createdAt: string;
};

/** Where a pin sits: a render of the gallery or a page of the shared sheets. */
export type CommentTarget = { renderId: string } | { sheet: string };

export type ClientThread = { pin: ClientComment & { x: number; y: number }; n: number; replies: ClientComment[] };

export const CLIENT_COMMENT_MAX = 1000;

const onTarget = (c: ClientComment, target: CommentTarget): boolean =>
  'renderId' in target ? c.renderId === target.renderId : c.renderId === null && c.sheet === target.sheet;

/** The target's threads: its top-level pins numbered 1..n in creation order, each with its replies, oldest first. */
export function threadsFor(comments: readonly ClientComment[], target: CommentTarget): ClientThread[] {
  const ordered = [...comments].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const threads: ClientThread[] = [];
  const byId = new Map<string, ClientThread>();
  for (const c of ordered) {
    if (c.parentId !== null || c.x === null || c.y === null || !onTarget(c, target)) continue;
    const thread: ClientThread = { pin: { ...c, x: c.x, y: c.y }, n: threads.length + 1, replies: [] };
    threads.push(thread);
    byId.set(c.id, thread);
  }
  for (const c of ordered) {
    if (c.parentId !== null) byId.get(c.parentId)?.replies.push(c);
  }
  return threads;
}

/** A pin position from a tap inside a box: fractions 0-1, clamped to the box. */
export function pinAt(
  tap: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { x: clamp((tap.x - box.left) / box.width), y: clamp((tap.y - box.top) / box.height) };
}

// EZD-1216: the pen's strokes and rules live in ./pen (no messages, so office screens can draw strokes).
export * from './pen';

// EZD-1207 (S18 Option card "Render switches to that option's client-ready render; if none, shows the option thumbnail
// with 'No rendering for this option'"; S18 Compare; vault/build/assumptions/EZD-1207.md Settled rows "Swaps to that
// option's render", "Compare"): the render card's slides once option renders are in it. A render of an option of a
// sent group stands with the group's other options' renders of the same angle (camera view, else site photo) as one
// slide, which shows the shown option's render there, or its 400 px snapshot when it has none. Other renders are their
// own slides. A group with a choice and no render at all gets one snapshot slide, after the others.

/** The client's option per group id; null or absent before a choice. */
export type OptionChoices = Record<string, string | null>;

export type GallerySlide =
  | { kind: 'render'; key: string; render: ClientRenderView }
  | {
      kind: 'option';
      key: string;
      groupId: string;
      /** The camera view or site photo id the slide's renders share; null for a group with no render. */
      angle: string | null;
      option: ClientOption;
      /** The shown option's render at this angle; null shows the option's snapshot and "No rendering for this option". */
      render: ClientRenderView | null;
    };

/** The angle a render is taken from: its camera view, else its site photo, else the render alone. */
export function renderAngle(r: ClientRenderView): string {
  return r.cameraViewId ?? r.sitePhotoId ?? `render:${r.id}`;
}

type OptionRef = { group: ClientOptionGroup; option: ClientOption };

function optionIndex(groups: readonly ClientOptionGroup[]): Map<string, OptionRef> {
  const out = new Map<string, OptionRef>();
  for (const group of groups) for (const option of group.options) out.set(option.optionId, { group, option });
  return out;
}

/** Per group and angle, each option's render there (the first in the list's order), in the order angles first appear. */
function optionAngles(
  renders: readonly ClientRenderView[],
  groups: readonly ClientOptionGroup[],
): Map<string, Map<string, Map<string, ClientRenderView>>> {
  const byOption = optionIndex(groups);
  const out = new Map<string, Map<string, Map<string, ClientRenderView>>>();
  for (const r of renders) {
    const ref = r.designOptionId === null ? undefined : byOption.get(r.designOptionId);
    if (!ref) continue;
    const angles = out.get(ref.group.groupId) ?? new Map<string, Map<string, ClientRenderView>>();
    out.set(ref.group.groupId, angles);
    const at = angles.get(renderAngle(r)) ?? new Map<string, ClientRenderView>();
    angles.set(renderAngle(r), at);
    if (!at.has(ref.option.optionId)) at.set(ref.option.optionId, r);
  }
  return out;
}

/** The option a group shows: the client's choice, else option A's render there, else the first option with one. */
function shownOption(group: ClientOptionGroup, choices: OptionChoices, at: Map<string, ClientRenderView>): ClientOption {
  const chosen = choices[group.groupId] ?? null;
  const hit = chosen === null ? undefined : group.options.find((o) => o.optionId === chosen);
  if (hit) return hit;
  return group.options.find((o) => at.has(o.optionId)) ?? group.options[0]!;
}

export function gallerySlides(
  renders: readonly ClientRenderView[],
  groups: readonly ClientOptionGroup[],
  choices: OptionChoices,
): GallerySlide[] {
  const byOption = optionIndex(groups);
  const angles = optionAngles(renders, groups);
  const slides: GallerySlide[] = [];
  const placed = new Set<string>();
  for (const r of renders) {
    const ref = r.designOptionId === null ? undefined : byOption.get(r.designOptionId);
    if (!ref) {
      slides.push({ kind: 'render', key: r.id, render: r });
      continue;
    }
    const angle = renderAngle(r);
    const key = `${ref.group.groupId}:${angle}`;
    if (placed.has(key)) continue;
    placed.add(key);
    const at = angles.get(ref.group.groupId)!.get(angle)!;
    const option = shownOption(ref.group, choices, at);
    slides.push({ kind: 'option', key, groupId: ref.group.groupId, angle, option, render: at.get(option.optionId) ?? null });
  }
  for (const group of groups) {
    if (angles.has(group.groupId)) continue;
    const chosen = choices[group.groupId] ?? null;
    const option = chosen === null ? undefined : group.options.find((o) => o.optionId === chosen);
    if (option) slides.push({ kind: 'option', key: `${group.groupId}:none`, groupId: group.groupId, angle: null, option, render: null });
  }
  return slides;
}

/** Settled: choosing an option moves the gallery to its group's first slide; -1 when the group has none. */
export function firstSlideOf(slides: readonly GallerySlide[], groupId: string): number {
  return slides.findIndex((s) => s.kind === 'option' && s.groupId === groupId);
}

/** Settled "Compare": the button shows when the send has an option group with two or more options. */
export function compareGroup(
  groups: readonly ClientOptionGroup[],
  current: GallerySlide | undefined,
): ClientOptionGroup | null {
  if (current?.kind === 'option') {
    const g = groups.find((x) => x.groupId === current.groupId);
    if (g && g.options.length >= 2) return g;
  }
  return groups.find((g) => g.options.length >= 2) ?? null;
}

export type CompareColumn = { option: ClientOption; render: ClientRenderView | null };

/**
 * Settled "Compare": the group's options side by side on one angle: the current slide's when it is one of the group's
 * option renders, else the angle with the most option renders (the first such in the list's order). Each column is
 * that option's render there, or null (its snapshot and "No rendering for this option").
 */
export function compareColumns(
  renders: readonly ClientRenderView[],
  group: ClientOptionGroup,
  current: GallerySlide | undefined,
): { angle: string | null; columns: CompareColumn[] } {
  const angles = optionAngles(renders, [group]).get(group.groupId) ?? new Map<string, Map<string, ClientRenderView>>();
  let angle: string | null = null;
  if (current?.kind === 'option' && current.groupId === group.groupId && current.angle !== null && angles.has(current.angle)) {
    angle = current.angle;
  } else {
    let most = 0;
    for (const [a, at] of angles) {
      if (at.size > most) {
        most = at.size;
        angle = a;
      }
    }
  }
  const at = angle === null ? undefined : angles.get(angle);
  return { angle, columns: group.options.map((option) => ({ option, render: at?.get(option.optionId) ?? null })) };
}

// EZD-3135b (2.5D build spec "Selections and materials"; AC-EZD-3135b-1, AC-EZD-3135b-3; vault/build/assumptions/
// EZD-3135b.md): one frozen surface of the send on the client page (GET /api/c/[token]/surfaces). `thumb` is a
// short-lived signed link to the selection's image (null on a color, or an image that cannot be signed); `swatch` a
// color's hex; `approvedAt` this send's approval of the surface, null while open. No price, cost or supplier field.
export type ClientSurface = {
  objectId: string;
  slotKey: string;
  room: string | null;
  label: string;
  name: string;
  kind: string;
  swatch: string | null;
  thumb: string | null;
  approvedAt: string | null;
};

export type ClientSurfacesResult =
  | { status: 'active'; surfaces: ClientSurface[] }
  | { status: 'expired'; company: string }
  | { status: 'not_found' }
  | { status: 'unavailable' };

const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** The surfaces of an answer, field by field; an entry missing its ids, label or name is left out. */
export function toClientSurfaces(raw: unknown): ClientSurface[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientSurface[] = [];
  for (const r of raw as unknown[]) {
    if (r === null || typeof r !== 'object') continue;
    const s = r as Record<string, unknown>;
    if (
      typeof s.objectId !== 'string' ||
      typeof s.slotKey !== 'string' ||
      typeof s.label !== 'string' ||
      typeof s.name !== 'string'
    )
      continue;
    out.push({
      objectId: s.objectId,
      slotKey: s.slotKey,
      room: strOrNull(s.room),
      label: s.label,
      name: s.name,
      kind: typeof s.kind === 'string' ? s.kind : '',
      swatch: strOrNull(s.swatch),
      thumb: strOrNull(s.thumb),
      approvedAt: strOrNull(s.approvedAt),
    });
  }
  return out;
}

/** The surfaces by room, rooms in the order their first surface comes; surfaces with no room last, as one group. */
export function surfacesByRoom(surfaces: readonly ClientSurface[]): { room: string | null; surfaces: ClientSurface[] }[] {
  const groups = new Map<string | null, ClientSurface[]>();
  for (const s of surfaces) {
    const list = groups.get(s.room);
    if (list) list.push(s);
    else groups.set(s.room, [s]);
  }
  const named = [...groups].filter(([room]) => room !== null);
  const none = groups.get(null);
  return [
    ...named.map(([room, list]) => ({ room, surfaces: list })),
    ...(none ? [{ room: null, surfaces: none }] : []),
  ];
}
