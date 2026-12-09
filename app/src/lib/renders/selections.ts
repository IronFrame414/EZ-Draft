// EZD-1111: moved here from lazy/render-setup/selections.ts (which re-exports it) so the Render view's server read
// (server/renders/view.ts) uses the same rows without reaching into a lazy module (11 Performance rule 7).
// EZD-1108 (S08 Controls "Selections list | Inspector | Shows selections not visible in render: countertop edge (with
// client choice date), cabinet finish, hardware, grout (open). | Read only."; board S08Render "Selections · Not visible
// in render"; vault/build/assumptions/EZD-1108.md Settled "Selections not in render": until the project's first client send
// the list comes from the model, each item marked open; after it, EZD-1211's rows below). Pure: the four rows, with the model's value where the model
// holds one. The model fields read: the countertop pieces' edge `profileId`s (EZD-417; named from the edge profile
// library, which the panel reads once when there is one) and the cabinet run members' `finish` text (EZD-402). The
// tile layout holds only the joint size (EZD-733) and the model has no hardware, so those rows have no value.
import type { Objects } from '../../editor/model/patches';

export const SELECTION_ROWS = ['countertop_edge', 'cabinet_finish', 'hardware', 'grout'] as const;
export type SelectionRow = (typeof SELECTION_ROWS)[number];

// EZD-1211 (assumptions EZD-1211 Settled "Pointer owed by EZD-1211: the S08 Selections list"): once the project has a
// client send the list is the selection rows: one row per offer of the client sends (the newest send per offer), the
// client's newest choice or open. The model rows above apply only before any send.
export type Selection = {
  /** One of the four model rows, or `offer` for a row of a client send (named by `label`). */
  readonly row: SelectionRow | 'offer';
  /** The model's value or the client's chosen item, or null when there is none. */
  readonly value: string | null;
  /** The model holds a value whose name is not known yet (an edge profile before its library is read). */
  readonly pending?: true;
  /** Client chose / open. A model row is always open. */
  readonly status: 'open' | 'chosen';
  /** An offer row: the offer's id, its label as sent, and when the client chose. */
  readonly offerId?: string;
  readonly label?: string;
  readonly chosenAt?: string;
};

/** One offer of the project's client sends with the client's newest choice (GET /api/projects/[id]/selections). */
export type SentOffer = {
  offerId: string;
  kind: string;
  label: string;
  choice: string | null;
  chosenAt: string | null;
};

/** `sent`: the project has a client send. */
export type SentOffers = { sent: boolean; offers: SentOffer[] };

/** The selection rows of the client sends: chosen with the item and its date, or open. */
export function selectionsFromSends(offers: readonly SentOffer[]): Selection[] {
  return offers.map((o) =>
    o.choice !== null
      ? {
          row: 'offer',
          offerId: o.offerId,
          label: o.label,
          value: o.choice,
          status: 'chosen',
          ...(o.chosenAt !== null ? { chosenAt: o.chosenAt } : {}),
        }
      : { row: 'offer', offerId: o.offerId, label: o.label, value: null, status: 'open' },
  );
}

/** A stable key for a row: the model row's name or the offer's id. */
export function selectionKey(s: Selection): string {
  return s.row === 'offer' ? `offer:${s.offerId ?? s.label ?? ''}` : s.row;
}

/** "Oct 11, 2026" for a row's choice date, in the given time zone (undefined: the device's). */
export function choiceDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(
    new Date(iso),
  );
}

const CABINET_MEMBERS = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
]);

/** The distinct cabinet finishes typed in the model, in the order first met, joined with ", ". */
function cabinetFinish(objects: Objects | null): string | null {
  if (objects === null) return null;
  const seen: string[] = [];
  for (const v of objects.values()) {
    if (!CABINET_MEMBERS.has(v.type)) continue;
    const attrs = (v.data as { attributes?: { finish?: unknown } }).attributes;
    const f = typeof attrs?.finish === 'string' ? attrs.finish.trim() : '';
    if (f !== '' && !seen.includes(f)) seen.push(f);
  }
  return seen.length === 0 ? null : seen.join(', ');
}

/** The edge profiles picked on the model's countertop edges, in the order first met. */
export function countertopProfileIds(objects: Objects | null): string[] {
  if (objects === null) return [];
  const seen: string[] = [];
  for (const v of objects.values()) {
    if (v.type !== 'countertop_piece') continue;
    const edges = (v.data as { attributes?: { edges?: unknown } }).attributes?.edges;
    if (!Array.isArray(edges)) continue;
    for (const e of edges) {
      const id = (e as { profileId?: unknown } | null)?.profileId;
      if (typeof id === 'string' && id !== '' && !seen.includes(id)) seen.push(id);
    }
  }
  return seen;
}

export type ProfileName = (profileId: string) => string | null;

function countertopEdge(objects: Objects | null, profileName: ProfileName): Selection {
  const ids = countertopProfileIds(objects);
  const names = ids.map(profileName).filter((n): n is string => n !== null && n !== '');
  if (names.length > 0) return { row: 'countertop_edge', value: names.join(', '), status: 'open' };
  return ids.length > 0
    ? { row: 'countertop_edge', value: null, pending: true, status: 'open' }
    : { row: 'countertop_edge', value: null, status: 'open' };
}

export function selectionsOf(
  objects: Objects | null,
  profileName: ProfileName = () => null,
  sent: SentOffers | null = null,
): Selection[] {
  if (sent !== null && sent.sent) return selectionsFromSends(sent.offers);
  return SELECTION_ROWS.map((row) =>
    row === 'countertop_edge'
      ? countertopEdge(objects, profileName)
      : { row, value: row === 'cabinet_finish' ? cabinetFinish(objects) : null, status: 'open' },
  );
}
