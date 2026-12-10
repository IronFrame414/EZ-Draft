// EZD-127 (04 Header card "N to review" pill; phase-01 EZD-127 "same count on the project card, kept in
// project.open_items_count ... never counted across tables on page load"): read one project's review summary
// through the member's session client (RLS: a project out of scope reads as none). The count is always the stored
// project.open_items_count; the open review_item rows are read only when the list is asked for.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  groupReviewItems,
  isReviewSource,
  type ReviewSource,
  type ReviewSummary,
} from '../../lib/review/sources';
import { fieldConflictsPath } from '../../lib/field-conflicts/types';
import { fieldMeasurementsPath } from '../../lib/field-measurements/types';
import type { Database } from '../db/database.types';

// `list=1` asks for the groups as well; no other value is accepted. Null = 400.
export function parseReviewQuery(params: URLSearchParams): { list: boolean } | null {
  const all = params.getAll('list');
  if (all.length === 0) return { list: false };
  if (all.length === 1 && all[0] === '1') return { list: true };
  return null;
}

// Null when the project is not visible to the caller.
export async function readReviewSummary(
  client: SupabaseClient<Database>,
  projectId: string,
  withList: boolean,
): Promise<ReviewSummary | null> {
  const project = await client
    .from('project')
    .select('open_items_count')
    .eq('id', projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;
  const count = project.data.open_items_count;
  if (!withList) return { count };
  const rows = await client
    .from('review_item')
    .select('source, source_ref, created_at')
    .eq('project_id', projectId)
    .is('resolved_at', null)
    .order('created_at', { ascending: false });
  if (rows.error) throw rows.error;
  const sources: ReviewSource[] = [];
  for (const r of rows.data) if (isReviewSource(r.source)) sources.push(r.source);
  const groups = groupReviewItems(sources);
  // EZD-1413 (assumptions EZD-1413 Settled "Where the screen opens"): the Field measurements line opens the review
  // screen (S21) in the editor, which lists the sent measurements and the rooms sent from Field measure, each room set
  // with "Open in Import review" (EZD-1418 opened Import review of the newest room set from here).
  // EZD-1204 (assumptions EZD-1204 Settled "Where the contractor reads sheet comments"): the Client comments line
  // opens the list of open client pins inside the review list; its href is that list's read.
  // EZD-1414 (assumptions EZD-1414 Settled "The list"): the Field conflicts line opens the Field conflicts list (a left
  // panel mode on the editor's Plan view).
  return {
    count,
    groups: groups.map((g) =>
      g.source === 'field_measure'
        ? { ...g, href: fieldMeasurementsPath(projectId) }
        : g.source === 'field_conflict'
          ? { ...g, href: fieldConflictsPath(projectId) }
          : g.source === 'client_comment'
            ? { ...g, href: `/api/projects/${encodeURIComponent(projectId)}/client-comments` }
            : g,
    ),
  };
}
