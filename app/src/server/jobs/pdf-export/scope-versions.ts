// EZD-735 (Q-0190 "a downloadable Scope PDF ... from any revision"; vault/build/assumptions/EZD-735.md Settled "Pick the
// working copy or any sent Version N or Rev N"; Q-0700 05 "Version N" after a send): the versions a Scope PDF can be
// made from, besides the working copy. A version sent to the client (model_version.is_sent, its version_no) is
// "Version N"; a checkpoint issued as a permit revision (permit_revision, its rev_no and description) is "Rev N". Both
// sit on one line in the order they were made (the checkpoint's created_at, then id), so the version "before" a picked
// one is the entry just ahead of it (vault/build/assumptions/EZD-735.md Open).
//
// Read with the client given: the Export route reads under the member's session (RLS limits it to projects in their
// scope); the export job reads with the secret key and passes the tenant.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../db/database.types';

type Db = SupabaseClient<Database>;

export type ScopeVersionKind = 'version' | 'revision';

export type ScopeVersion = {
  // The checkpoint (model_version id).
  id: string;
  kind: ScopeVersionKind;
  // version_no for a sent version, rev_no for a revision.
  no: number;
  // The revision's description; null for a sent version or a revision without one.
  description: string | null;
  createdAt: string;
};

// The label a version prints with and is named by: "Version N" or "Rev N" (Q-0700 05; S13 "Rev 0", "Rev 1").
export function scopeVersionLabel(v: Pick<ScopeVersion, 'kind' | 'no'>): string {
  return v.kind === 'revision' ? `Rev ${v.no}` : `Version ${v.no}`;
}

export const WORKING_COPY_LABEL = 'Working copy';

// The project's sent versions and issued revisions, oldest first. A checkpoint that is both is listed once, as its
// revision.
export async function readScopeVersions(db: Db, projectId: string, tenantId?: string): Promise<ScopeVersion[]> {
  let revQ = db.from('permit_revision').select('model_version_id, rev_no, description').eq('project_id', projectId);
  let sentQ = db.from('model_version').select('id, version_no, created_at').eq('project_id', projectId).eq('is_sent', true);
  if (tenantId !== undefined) {
    revQ = revQ.eq('tenant_id', tenantId);
    sentQ = sentQ.eq('tenant_id', tenantId);
  }
  const [revs, sent] = await Promise.all([revQ, sentQ]);
  if (revs.error) throw revs.error;
  if (sent.error) throw sent.error;
  const byId = new Map<string, ScopeVersion>();
  for (const s of sent.data)
    if (s.version_no !== null)
      byId.set(s.id, { id: s.id, kind: 'version', no: s.version_no, description: null, createdAt: s.created_at });
  if (revs.data.length > 0) {
    let q = db
      .from('model_version')
      .select('id, created_at')
      .eq('project_id', projectId)
      .in(
        'id',
        revs.data.map((r) => r.model_version_id),
      );
    if (tenantId !== undefined) q = q.eq('tenant_id', tenantId);
    const made = await q;
    if (made.error) throw made.error;
    const at = new Map(made.data.map((m) => [m.id, m.created_at]));
    for (const r of revs.data) {
      const createdAt = at.get(r.model_version_id);
      if (createdAt === undefined) continue;
      byId.set(r.model_version_id, {
        id: r.model_version_id,
        kind: 'revision',
        no: r.rev_no,
        description: r.description,
        createdAt,
      });
    }
  }
  return [...byId.values()].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    return ta !== tb ? ta - tb : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
