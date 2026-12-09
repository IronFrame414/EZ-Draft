// EZD-1208 (S18 Selections rows; S18b Choose; AC-EZD-1208-1; vault/build/assumptions/EZD-1208.md Settled rows
// "selection table", "Events and notification"): the client's choice and the members' read of a project's choices.
// The client writes only through choose_selection (anon, keyed by the token's hash; it checks the link is live, the
// offer and choice are on the send, and the send is not approved, then writes selection.option_chosen and the
// client_response notification in the same transaction). Members read through project_selections (tenant and
// project scope again; the route checks View projects). The token never leaves here and nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

export type ChooseResult =
  | { status: 'chosen'; offerId: string; choice: string; chosenAt: string }
  | { status: 'not_found' }
  | { status: 'invalid' }
  | { status: 'locked' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function chooseSelection(
  token: unknown,
  offerId: string,
  choice: string,
  opts: { client?: Db } = {},
): Promise<ChooseResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  if (!UUID.test(offerId) || choice.length < 1 || choice.length > 100) return { status: 'invalid' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('choose_selection', {
    p_token_hash: hashClientToken(token),
    p_offer: offerId,
    p_choice: choice,
  });
  if (error) throw error;
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.status === 'chosen' && typeof r.offerId === 'string' && typeof r.choice === 'string') {
    return { status: 'chosen', offerId: r.offerId, choice: r.choice, chosenAt: String(r.chosenAt) };
  }
  if (r.status === 'invalid' || r.status === 'locked') return { status: r.status };
  return { status: 'not_found' };
}

export type ProjectSelection = { offerId: string; choice: string; chosenAt: string; sentPackageId: string };

/** For each offer, the newest choice across the project's client sends; null when the project is out of reach. */
export async function listProjectSelections(db: Db, projectId: string): Promise<ProjectSelection[] | null> {
  const { data, error } = await db.rpc('project_selections', { p_project: projectId });
  if (error) throw error;
  if (!Array.isArray(data)) return null;
  return (data as Record<string, unknown>[]).map((r) => ({
    offerId: String(r.offerId),
    choice: String(r.choice),
    chosenAt: String(r.chosenAt),
    sentPackageId: String(r.sentPackageId),
  }));
}

// EZD-1211 (assumptions EZD-1211 Settled "Pointer owed by EZD-1211: the S08 Selections list"): whether the project
// has a client send, and each offer of its client sends (the newest send per offer) with the client's newest choice
// by its label, or null while it is open. Null when the project is out of reach. No price field.
export type ProjectSelectionOffer = {
  offerId: string;
  kind: string;
  label: string;
  choice: string | null;
  chosenAt: string | null;
};

export type ProjectSelectionOffers = { sent: boolean; offers: ProjectSelectionOffer[] };

export async function listProjectSelectionOffers(db: Db, projectId: string): Promise<ProjectSelectionOffers | null> {
  const { data, error } = await db.rpc('project_selection_offers', { p_project: projectId });
  if (error) throw error;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const r = data as Record<string, unknown>;
  const rows = Array.isArray(r.offers) ? (r.offers as Record<string, unknown>[]) : [];
  return {
    sent: r.sent === true,
    offers: rows
      .filter((o) => typeof o.offerId === 'string' && typeof o.label === 'string')
      .map((o) => ({
        offerId: String(o.offerId),
        kind: String(o.kind),
        label: String(o.label),
        choice: typeof o.choice === 'string' ? o.choice : null,
        chosenAt: typeof o.chosenAt === 'string' ? o.chosenAt : null,
      })),
  };
}
