// EZD-417 (03c edge_profile, selection_offer; S04b Permissions "See sell prices: price differences in the offered
// list", "Send to client: Edit offered edges"; 13b R2; supabase/migrations/20261122160000_edge_profile.sql and 20261122160100_selection_offer.sql):
// the edge profile library and a project's edge offers, read under the member's session (RLS: company and project
// scope). Rates are sell prices: they leave here only when the caller says the member holds See sell prices.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type { EdgeOffer, EdgeProfile } from '../../editor/countertops/edge-profile';
import { isCustomEdgeKey } from '../../lib/catalog/edge-library';
import { errorType } from '../errors/fingerprint';
import { reportError } from '../errors/report';
import { emit } from '../events';
import type { Permitted } from '../permissions';

type Db = SupabaseClient<Database>;

type ProfileRow = {
  id: string;
  tenant_id?: string;
  key: string;
  name: string;
  section_svg: string;
  thickness: number | string | null;
  radius: number | string | null;
};
const lengthOf = (v: number | string | null) => (v === null ? null : Number(v));
const toProfile = (r: ProfileRow): EdgeProfile => ({
  id: r.id,
  key: r.key,
  name: r.name,
  sectionSvg: r.section_svg,
  custom: isCustomEdgeKey(r.key),
  thickness: lengthOf(r.thickness),
  radius: lengthOf(r.radius),
});

// The company library in order; a company's first read seeds the seven profiles (edge_profile_library).
export async function listEdgeProfiles(db: Db): Promise<EdgeProfile[]> {
  const { data, error } = await db.rpc('edge_profile_library');
  if (error) throw error;
  return (data ?? []).map(toProfile);
}

// EZD-1617 (S15e Decision 3; vault/build/assumptions/EZD-1617.md Settled "Edge profile library"): the Settings ›
// Catalog writes, through the definer functions (settings_catalog; the six standard profiles are fixed).
export type EdgeUsage = { tops: number; projects: number };

/** How many tops and projects offer each profile (company-wide); a profile no top offers is not listed. */
export async function edgeProfileUsage(db: Db): Promise<Record<string, EdgeUsage>> {
  const { data, error } = await db.rpc('edge_profile_usage');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.profile_id, { tops: r.tops, projects: r.projects }]));
}

export type EdgeWriteFailure =
  | { ok: false; code: 'permission_denied' | 'invalid_input' | 'name_taken' | 'not_found' | 'standard_profile' }
  | { ok: false; code: 'profile_in_use'; tops: number; projects: number };

function edgeFailure(error: { code?: string; message?: string; details?: string; hint?: string }): EdgeWriteFailure | null {
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === 'P0002') return { ok: false, code: 'not_found' };
  if (error.code === '22023') {
    return { ok: false, code: error.message === 'standard_profile' ? 'standard_profile' : 'invalid_input' };
  }
  if (error.code === '23505') return { ok: false, code: 'name_taken' };
  if (error.code === '23503' && error.message === 'profile_in_use') {
    return { ok: false, code: 'profile_in_use', tops: Number(error.details) || 0, projects: Number(error.hint) || 0 };
  }
  return null;
}

export async function addEdgeProfile(
  db: Db,
  input: { name: string; thickness: number; radius: number; sectionSvg: string },
): Promise<{ ok: true; profile: EdgeProfile; tenantId: string } | EdgeWriteFailure> {
  const { data, error } = await db.rpc('add_edge_profile', {
    p_name: input.name,
    p_thickness: input.thickness,
    p_radius: input.radius,
    p_svg: input.sectionSvg,
  });
  if (error) {
    const f = edgeFailure(error);
    if (f) return f;
    throw error;
  }
  const row = (data ?? [])[0];
  if (!row) throw new Error('add_edge_profile_no_row');
  return { ok: true, profile: toProfile(row), tenantId: row.tenant_id };
}

export async function updateEdgeProfile(
  db: Db,
  id: string,
  input: { name?: string; thickness?: number; radius?: number; sectionSvg?: string },
): Promise<{ ok: true; profile: EdgeProfile; tenantId: string } | EdgeWriteFailure> {
  const { data, error } = await db.rpc('update_edge_profile', {
    p_id: id,
    p_name: input.name ?? null,
    p_thickness: input.thickness ?? null,
    p_radius: input.radius ?? null,
    p_svg: input.sectionSvg ?? null,
  } as never);
  if (error) {
    const f = edgeFailure(error);
    if (f) return f;
    throw error;
  }
  const row = (data ?? [])[0];
  if (!row) throw new Error('update_edge_profile_no_row');
  return { ok: true, profile: toProfile(row), tenantId: row.tenant_id };
}

/** The profile's current row (company scope by RLS); null when it is not the member's company's. */
export async function readEdgeProfile(db: Db, id: string): Promise<EdgeProfile | null> {
  const { data, error } = await db
    .from('edge_profile')
    .select('id, key, name, section_svg, thickness, radius')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data === null ? null : toProfile(data);
}

export async function deleteEdgeProfile(
  db: Db,
  id: string,
): Promise<{ ok: true; tenantId: string } | EdgeWriteFailure> {
  const { data, error } = await db.rpc('delete_edge_profile', { p_id: id });
  if (error) {
    const f = edgeFailure(error);
    if (f) return f;
    throw error;
  }
  return { ok: true, tenantId: data as string };
}

type OfferRow = {
  id: string;
  subject_id: string;
  choices: string[];
  price_deltas: number[] | string[];
  status: string;
};

function toOffer(r: OfferRow, withRates: boolean): EdgeOffer {
  return {
    id: r.id,
    pieceId: r.subject_id,
    status: r.status === 'chosen' ? 'chosen' : 'open',
    choices: r.choices.map((profileId, i) =>
      withRates ? { profileId, ratePerLf: Number(r.price_deltas[i] ?? 0) } : { profileId },
    ),
  };
}

// null when the project is not one the member can see (another company's, or out of scope).
export async function listEdgeOffers(
  db: Db,
  projectId: string,
  withRates: boolean,
): Promise<EdgeOffer[] | null> {
  const project = await db.from('project').select('id').eq('id', projectId).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;
  // The rates are read only for a member who may see them.
  const columns = withRates ? 'id, subject_id, choices, price_deltas, status' : 'id, subject_id, choices, status';
  const { data, error } = await db
    .from('selection_offer')
    .select(columns)
    .eq('project_id', projectId)
    .eq('kind', 'edge_profile')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as OfferRow[]).map((r) => toOffer({ ...r, price_deltas: r.price_deltas ?? [] }, withRates));
}

export type SaveEdgeOfferInput = {
  projectId: string;
  pieceId: string;
  choices: ReadonlyArray<{ profileId: string; ratePerLf?: number }>;
};

export type SaveEdgeOfferResult =
  | { ok: true; offer: EdgeOffer | null }
  | { ok: false; code: 'permission_denied' | 'project_not_found' | 'invalid_input' };

// Edit offered edges through save_edge_offer (definer: Send to client and project scope again). Without See sell
// prices no rate is sent: the function keeps the saved rates and enters 0 for a new choice.
export async function saveEdgeOffer(
  db: Db,
  input: SaveEdgeOfferInput,
  withRates: boolean,
): Promise<SaveEdgeOfferResult> {
  const { data, error } = await db.rpc('save_edge_offer', {
    p_project: input.projectId,
    p_piece: input.pieceId,
    p_choices: input.choices.map((c) => c.profileId),
    ...(withRates ? { p_rates: input.choices.map((c) => c.ratePerLf ?? 0) } : {}),
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const offer = (data as { offer: OfferRow | null }).offer;
  return { ok: true, offer: offer === null ? null : toOffer(offer, withRates) };
}

/** catalog.settings_updated for an edge library change (S15e Events emitted; no money). A failed emit is reported and
 * does not fail the change (as PUT /api/settings/catalog). */
export async function emitEdgeLibraryUpdated(p: Permitted, tenantId: string, location: string): Promise<void> {
  try {
    await emit(
      'catalog.settings_updated',
      { section: 'catalog', parts: ['edge_profiles'] },
      { tenantId, actorId: p.session.appUserId },
    );
  } catch (e) {
    try {
      await reportError(new Error('catalog_settings_event_failed'), {
        source: 'function',
        location,
        tags: { 'ezd.cause': errorType(e) },
      });
    } catch {
      /* reportError never throws; guarded as route-failure.ts does */
    }
  }
}
