// EZD-1215 (S18 Data shown "Client-ready renders ... selection items ... Shared sheets"; S18b Step indicator "m = number
// of selection groups in this send | Order set by the contractor"; AC-EZD-1215-1; vault/build/assumptions/EZD-1215.md
// Settled rows "Where the composer lives", "What is stored on sent_package", "Finish offers", "Money in the send"):
// the Send to client composer's lists, and what a send freezes from the ticks.
//
// readComposer: the three lists the dialog ticks, read under the member's session (RLS: company and project scope).
//   Renders are the client-ready ones (EZD-1114's listClientRenders); sheets are each set's (the set selector's read,
//   loadProjectSheetSets); offers are the project's open edge offers (EZD-417), then its finish offers. No rate, total,
//   cost or sell field leaves here: the member sees names only.
// freezeShared: the server builds sent_package.shared from the ticked ids, never from browser data. Renders keep the
//   client-ready order with their frozen thumb and preview paths; sheets keep set order (the request's order is not
//   trusted); offers keep the contractor's order. An edge offer's choices carry only the per-profile total (rate per LF
//   x the top's exposed LF, EZD-417's edgeOfferTotal); a finish choice carries the item's name, brand and finish. An id
//   that is not in its list refuses the send (invalid_input).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  countertopPieceDataSchema,
  designOptionDataSchema,
  edgeOfferTotal,
  type CountertopPieceData,
} from '@ezdraft/geometry';
import type { SendOptionGroup, SendSet } from '../../lib/sends/sends';
import type { Composer, ComposerOffer, ComposerOptionGroup, ComposerSet } from '../../lib/sends/composer';
import type { Database } from '../db/database.types';
import { listClientRenders } from '../renders/client-renders';
import { loadProjectSheetSets } from '../sheets/sheets';

type Db = SupabaseClient<Database>;

// The edge offer's label (assumptions EZD-1209 "More than one top with an offer"): "Countertop edge", or
// "Countertop edge · {piece label}" when the send has two or more. The client page shows it as sent.
export const EDGE_OFFER_LABEL = 'Countertop edge';

type OfferRow = {
  id: string;
  kind: string;
  subject_id: string;
  choices: string[];
  label: string | null;
  created_at: string;
};

async function readOffers(db: Db, projectId: string, ids?: readonly string[]): Promise<OfferRow[]> {
  let q = db
    .from('selection_offer')
    .select('id, kind, subject_id, choices, label, created_at')
    .eq('project_id', projectId)
    .eq('status', 'open')
    .in('kind', ['edge_profile', 'finish'])
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (ids !== undefined) q = q.in('id', [...ids]);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as OfferRow[];
}

async function readPieces(db: Db, projectId: string, ids: readonly string[]): Promise<Map<string, CountertopPieceData>> {
  const out = new Map<string, CountertopPieceData>();
  if (ids.length === 0) return out;
  const { data, error } = await db
    .from('model_object')
    .select('object_id, data')
    .eq('project_id', projectId)
    .eq('type', 'countertop_piece')
    .eq('deleted', false)
    .in('object_id', [...ids]);
  if (error) throw error;
  for (const r of data ?? []) {
    const parsed = countertopPieceDataSchema.safeParse(r.data);
    if (parsed.success) out.set(r.object_id.toLowerCase(), parsed.data);
  }
  return out;
}

type Profile = { id: string; key: string; name: string };
type Item = { id: string; name: string; brand: string | null; finish: string | null };

async function readNames(
  db: Db,
  offers: readonly OfferRow[],
): Promise<{ profiles: Map<string, Profile>; items: Map<string, Item> }> {
  const profileIds = [...new Set(offers.filter((o) => o.kind === 'edge_profile').flatMap((o) => o.choices))];
  const itemIds = [...new Set(offers.filter((o) => o.kind === 'finish').flatMap((o) => o.choices))];
  const [profiles, items] = await Promise.all([
    profileIds.length === 0
      ? Promise.resolve({ data: [] as Profile[], error: null })
      : db.from('edge_profile').select('id, key, name').in('id', profileIds),
    itemIds.length === 0
      ? Promise.resolve({ data: [] as Item[], error: null })
      : db.from('catalog_item').select('id, name, brand, finish').in('id', itemIds),
  ]);
  if (profiles.error) throw profiles.error;
  if (items.error) throw items.error;
  return {
    profiles: new Map((profiles.data ?? []).map((p) => [p.id.toLowerCase(), p])),
    items: new Map((items.data ?? []).map((i) => [i.id.toLowerCase(), i])),
  };
}

function edgeLabel(piece: CountertopPieceData | undefined, edgeCount: number): string {
  return edgeCount >= 2 && piece !== undefined ? `${EDGE_OFFER_LABEL} · ${piece.attributes.label}` : EDGE_OFFER_LABEL;
}

// EZD-1214 (assumptions EZD-1214 Settled "After approval"): the option groups a signed approval decided (one option
// Approved, the others Archived). The status is the server's (design_option_send_status), never the model's.
async function readDecidedGroups(db: Db, projectId: string): Promise<Set<string>> {
  const { data, error } = await db.rpc('design_option_send_status', { p_project: projectId });
  if (error) throw error;
  const rows = Array.isArray(data) ? (data as { groupId?: unknown; options?: unknown }[]) : [];
  return new Set(
    rows.filter((r) => typeof r.groupId === 'string' && Array.isArray(r.options)).map((r) => String(r.groupId).toLowerCase()),
  );
}

// EZD-1206 (assumptions EZD-1206 Settled "One send path"): the working copy's option groups whose options are not
// approved or archived, each with its option letters in order; groups by name. No cost line is read. EZD-1214: nor a
// group a signed approval decided.
async function readOptionGroups(db: Db, projectId: string): Promise<ComposerOptionGroup[]> {
  const [{ data, error }, closed] = await Promise.all([
    db
      .from('model_object')
      .select('object_id, data')
      .eq('project_id', projectId)
      .eq('type', 'design_option')
      .eq('deleted', false),
    readDecidedGroups(db, projectId),
  ]);
  if (error) throw error;
  const groups = new Map<
    string,
    { id: string; names: Map<string, string>; ids: Map<string, string>; labels: string[]; closed: boolean }
  >();
  for (const r of data ?? []) {
    const parsed = designOptionDataSchema.safeParse(r.data);
    if (!parsed.success) continue;
    const d = parsed.data;
    const key = d.groupId.toLowerCase();
    let g = groups.get(key);
    if (g === undefined) {
      g = { id: key, names: new Map(), ids: new Map(), labels: [], closed: false };
      groups.set(key, g);
    }
    g.names.set(d.label, d.groupName);
    g.ids.set(d.label, r.object_id);
    g.labels.push(d.label);
    if (d.status === 'approved' || d.status === 'archived') g.closed = true;
  }
  return [...groups.values()]
    .filter((g) => !g.closed && !closed.has(g.id))
    .map((g) => {
      const labels = [...g.labels].sort();
      // The name of option A (else the first) names the group, as on the 3D inspector (options.ts optionGroups).
      return { id: g.id, name: g.names.get(labels[0]!) ?? '', labels, optionIds: labels.map((l) => g.ids.get(l)!) };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** The composer's lists; null when the project is not one the member can see. */
export async function readComposer(db: Db, projectId: string): Promise<Composer | null> {
  const [sets, renders, offers, optionGroups] = await Promise.all([
    loadProjectSheetSets(db, projectId),
    listClientRenders(db, projectId),
    readOffers(db, projectId),
    readOptionGroups(db, projectId),
  ]);
  if (sets === null) return null;
  // Edge offers first, then finish offers (Settled "Where the composer lives").
  const ordered = [...offers.filter((o) => o.kind === 'edge_profile'), ...offers.filter((o) => o.kind === 'finish')];
  const pieces = await readPieces(
    db,
    projectId,
    ordered.filter((o) => o.kind === 'edge_profile').map((o) => o.subject_id),
  );
  // An edge offer whose top is no longer in the model is not offered: its totals cannot be worked out, and the client
  // would read every profile as Included (assumptions EZD-1215).
  const live = ordered.filter((o) => o.kind !== 'edge_profile' || pieces.has(o.subject_id.toLowerCase()));
  const edges = live.filter((o) => o.kind === 'edge_profile');
  const names = await readNames(db, live);
  const list: ComposerOffer[] = live.map((o) =>
    o.kind === 'edge_profile'
      ? {
          id: o.id,
          kind: 'edge_profile',
          label: edgeLabel(pieces.get(o.subject_id.toLowerCase()), edges.length),
          items: o.choices.flatMap((c) => {
            const p = names.profiles.get(c.toLowerCase());
            return p ? [{ id: p.id, name: p.name }] : [];
          }),
        }
      : {
          id: o.id,
          kind: 'finish',
          label: o.label ?? '',
          items: o.choices.flatMap((c) => {
            const i = names.items.get(c.toLowerCase());
            return i ? [{ id: i.id, name: i.name }] : [];
          }),
        },
  );
  const composerSets: ComposerSet[] = sets.map((s) => ({
    kind: s.kind,
    id: s.id,
    sheets: s.sheets.map((x) => ({ number: x.number, title: x.title })),
  }));
  return {
    renders: renders.map((r) => ({ id: r.id, code: r.code, name: r.name })),
    sets: composerSets,
    offers: list,
    optionGroups,
    renderOptions: Object.fromEntries(renders.map((r) => [r.id, r.designOptionId])),
  };
}

export type ComposerTicks = {
  renders: readonly string[];
  sheets: readonly string[];
  offers: readonly string[];
  // EZD-1206: the ticked option groups with their snapshot uploads; send_to_client freezes them from the checkpoint.
  optionGroups?: readonly SendOptionGroup[];
};

// The frozen shapes (assumptions EZD-1208 Settled "Which offers a send carries"; EZD-1209 "What a frozen edge offer
// must carry"). No cost, sell or markup field: an edge choice's priceDeltaTotal is the one price (S18b Decision 2).
export type FrozenChoice = {
  key: string;
  label: string;
  catalogItemId?: string;
  brand?: string;
  finish?: string;
  priceDeltaTotal?: number;
};
export type FrozenOffer = {
  offerId: string;
  kind: 'edge_profile' | 'finish';
  label: string;
  pieceId?: string;
  choices: FrozenChoice[];
};
export type FrozenRender = { renderId: string; thumbPath: string; previewPath: string };
// EZD-1206: optionGroups goes to send_to_client as asked ({ groupId, uploadId, specs }); the function stores each group
// frozen from the checkpoint ({ groupId, groupName, offerId, uploadId, options: [{ optionId, label, name, spec,
// snapshot: { full, thumb } }] }).
export type Shared = {
  offers: FrozenOffer[];
  renders: FrozenRender[];
  sheets?: string[];
  optionGroups?: SendOptionGroup[];
};

export type FreezeResult =
  | { ok: true; shared: Shared; set: SendSet | null }
  | { ok: false; code: 'invalid_input' | 'project_not_found' };

const lower = (s: string) => s.toLowerCase();

/** What the send shares, from the composer's ticks. No sheets ticked: the send carries no set (no Plans tab). */
export async function freezeShared(
  db: Db,
  projectId: string,
  set: SendSet | null,
  ticks: ComposerTicks,
): Promise<FreezeResult> {
  if (ticks.sheets.length > 0 && set === null) return { ok: false, code: 'invalid_input' };
  const [renders, sets, offerRows] = await Promise.all([
    ticks.renders.length === 0 ? Promise.resolve([]) : listClientRenders(db, projectId),
    ticks.sheets.length === 0 ? Promise.resolve(null) : loadProjectSheetSets(db, projectId),
    ticks.offers.length === 0 ? Promise.resolve([]) : readOffers(db, projectId, ticks.offers),
  ]);

  // Renders, in the client-ready order.
  const renderIds = new Set(ticks.renders.map(lower));
  const frozenRenders: FrozenRender[] = renders
    .filter((r) => renderIds.has(lower(r.id)))
    .map((r) => ({ renderId: r.id, thumbPath: r.thumbPath, previewPath: r.previewPath }));
  if (frozenRenders.length !== renderIds.size) return { ok: false, code: 'invalid_input' };

  // Sheets, in set order.
  let sheets: string[] | undefined;
  if (ticks.sheets.length > 0 && set !== null) {
    if (sets === null) return { ok: false, code: 'project_not_found' };
    const summary = sets.find((s) => s.kind === set.kind);
    if (summary === undefined || (set.id !== null && lower(summary.id ?? '') !== lower(set.id))) {
      return { ok: false, code: 'invalid_input' };
    }
    const wanted = new Set(ticks.sheets);
    sheets = summary.sheets.map((s) => s.number).filter((n) => wanted.has(n));
    if (sheets.length !== wanted.size) return { ok: false, code: 'invalid_input' };
  }

  // Offers, in the contractor's order.
  const byId = new Map(offerRows.map((o) => [lower(o.id), o]));
  const picked: OfferRow[] = [];
  for (const id of ticks.offers) {
    const row = byId.get(lower(id));
    if (row === undefined || picked.includes(row)) return { ok: false, code: 'invalid_input' };
    picked.push(row);
  }
  const edges = picked.filter((o) => o.kind === 'edge_profile');
  const [pieces, names, rates] = await Promise.all([
    readPieces(db, projectId, edges.map((o) => o.subject_id)),
    readNames(db, picked),
    readRates(db, edges.map((o) => o.id)),
  ]);
  const offers: FrozenOffer[] = [];
  for (const o of picked) {
    if (o.kind === 'edge_profile') {
      const piece = pieces.get(lower(o.subject_id));
      // A top no longer in the model: the offer cannot be priced, so it is refused (readComposer does not list it).
      if (piece === undefined) return { ok: false, code: 'invalid_input' };
      const deltas = rates.get(lower(o.id)) ?? [];
      const choices: FrozenChoice[] = o.choices.flatMap((c, i) => {
        const p = names.profiles.get(lower(c));
        if (!p) return [];
        const rate = Number(deltas[i] ?? 0);
        return [{ key: p.key, label: p.name, priceDeltaTotal: edgeOfferTotal(rate, piece) }];
      });
      if (choices.length === 0) return { ok: false, code: 'invalid_input' };
      offers.push({
        offerId: o.id,
        kind: 'edge_profile',
        label: edgeLabel(piece, edges.length),
        pieceId: o.subject_id,
        choices,
      });
    } else {
      const choices: FrozenChoice[] = o.choices.flatMap((c) => {
        const item = names.items.get(lower(c));
        if (!item) return [];
        return [
          {
            key: item.id,
            label: item.name,
            catalogItemId: item.id,
            ...(item.brand ? { brand: item.brand } : {}),
            ...(item.finish ? { finish: item.finish } : {}),
          },
        ];
      });
      if (choices.length === 0 || !o.label) return { ok: false, code: 'invalid_input' };
      offers.push({ offerId: o.id, kind: 'finish', label: o.label, choices });
    }
  }

  // EZD-1206: a group named twice refuses the send (send_to_client checks each against the checkpoint).
  const groups = ticks.optionGroups ?? [];
  if (new Set(groups.map((g) => lower(g.groupId))).size !== groups.length) return { ok: false, code: 'invalid_input' };
  // EZD-1214: a group a signed approval decided is not sent again (Settled "After approval").
  if (groups.length > 0) {
    const decided = await readDecidedGroups(db, projectId);
    if (groups.some((g) => decided.has(lower(g.groupId)))) return { ok: false, code: 'invalid_input' };
  }

  return {
    ok: true,
    shared: {
      offers,
      renders: frozenRenders,
      ...(sheets === undefined ? {} : { sheets }),
      ...(groups.length === 0
        ? {}
        : { optionGroups: groups.map((g) => ({ groupId: g.groupId, uploadId: g.uploadId, specs: { ...g.specs } })) }),
    },
    set: sheets === undefined ? null : set,
  };
}

// The edge offers' rates per LF (sell prices): read here only to freeze each choice's total, never returned.
async function readRates(db: Db, ids: readonly string[]): Promise<Map<string, (number | string)[]>> {
  const out = new Map<string, (number | string)[]>();
  if (ids.length === 0) return out;
  const { data, error } = await db.from('selection_offer').select('id, price_deltas').in('id', [...ids]);
  if (error) throw error;
  for (const r of data ?? []) out.set(lower(r.id), r.price_deltas as (number | string)[]);
  return out;
}

export type FinishOfferResult =
  | { ok: true; offer: { id: string; label: string; items: string[] } }
  | { ok: false; code: 'permission_denied' | 'project_not_found' | 'offer_not_found' | 'invalid_input' };

/** Create (offerId null) or change a finish offer through save_finish_offer (Send to client and scope again). */
export async function saveFinishOffer(
  db: Db,
  input: { projectId: string; offerId: string | null; label: string; items: readonly string[] },
): Promise<FinishOfferResult> {
  const { data, error } = await db.rpc('save_finish_offer', {
    p_project: input.projectId,
    // The generated type has no null for a uuid argument; the function takes null for "new".
    p_offer: input.offerId as string,
    p_label: input.label,
    p_items: [...input.items],
  });
  if (error) return { ok: false, code: rpcCode(error) };
  const offer = (data as { offer: { id: string; label: string; choices: string[] } }).offer;
  return { ok: true, offer: { id: offer.id, label: offer.label, items: offer.choices } };
}

export async function deleteFinishOffer(
  db: Db,
  projectId: string,
  offerId: string,
): Promise<{ ok: true } | { ok: false; code: FinishOfferErrorCode }> {
  const { error } = await db.rpc('delete_finish_offer', { p_project: projectId, p_offer: offerId });
  if (error) return { ok: false, code: rpcCode(error) };
  return { ok: true };
}

type FinishOfferErrorCode = 'permission_denied' | 'project_not_found' | 'offer_not_found' | 'invalid_input';

function rpcCode(error: { code?: string; message?: string }): FinishOfferErrorCode {
  if (error.code === '42501') return 'permission_denied';
  if (error.code === '22023') return 'invalid_input';
  if (error.code === 'P0002') return error.message === 'offer_not_found' ? 'offer_not_found' : 'project_not_found';
  throw error;
}
