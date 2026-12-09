// EZD-127 (04 Header card "N to review" pill; phase-01 EZD-127 "list fed by typed sources that later features
// register"): the review sources, shared by the browser and the server. No React, no Supabase. The order is the
// 04 Header card row's order and the review list's order. The database check on review_item.source holds the same
// seven values (supabase/migrations/20261118231270_create_review_item.sql); a source feature opens and resolves its
// items with private.add_review_item / private.resolve_review_item.
// EZD-908 (S11 Entry points "New reference version received ("New rev" badge; "N to review" pill)";
// vault/build/assumptions/EZD-908.md Settled "New rev badge and the review pill"): an eighth source,
// reference_revision, after orphan_flag (20261202170000_reference_versions.sql), opened for each new architect
// version and resolved by Keep or Accept (EZD-910).
// EZD-919 (S12 Entry points "Mismatch count in the N to review pill"; vault/build/assumptions/EZD-919.md Settled
// "Review pill"): a ninth source, supplier_mismatch, after reference_revision (20261205233000_supplier_mismatch.sql),
// opened for each open supplier tag mismatch and resolved by Update plan to match or Keep plan, flag to supplier.
// EZD-1115 (07 model.saved "sets Model changed on renders ... (badge + review pill ...)"; S08b Controls "Model changed
// choice"): a tenth source, render_model_changed, after supplier_mismatch (20261209010000_render_model_change.sql),
// opened by the render_check job for each render it flags and resolved by Keep as-is, Mark outdated or Hide from client.
import type { MessageKey } from '../../server/messages/catalog';

export const REVIEW_SOURCES = [
  'render_approval',
  'translation',
  'field_conflict',
  'field_measure',
  'client_comment',
  'code_warning',
  'orphan_flag',
  'reference_revision',
  'supplier_mismatch',
  'render_model_changed',
] as const;

export type ReviewSource = (typeof REVIEW_SOURCES)[number];

export const REVIEW_SOURCE_LABEL_KEYS: Record<ReviewSource, MessageKey> = {
  render_approval: 'office.review_list.source.render_approval',
  translation: 'office.review_list.source.translation',
  field_conflict: 'office.review_list.source.field_conflict',
  field_measure: 'office.review_list.source.field_measure',
  client_comment: 'office.review_list.source.client_comment',
  code_warning: 'office.review_list.source.code_warning',
  orphan_flag: 'office.review_list.source.orphan_flag',
  reference_revision: 'office.review_list.source.arch_rev',
  supplier_mismatch: 'office.review_list.source.supplier_mismatch',
  render_model_changed: 'office.review_list.source.render_model_changed',
};

export const isReviewSource = (v: unknown): v is ReviewSource =>
  typeof v === 'string' && (REVIEW_SOURCES as readonly string[]).includes(v);

// One line of the review list: a source and how many of its items are open. EZD-1418: `href` is where the line
// opens, when its source has a page (field measurements: Import review of the newest sent rooms).
export type ReviewGroup = { source: ReviewSource; count: number; href?: string };

// The pill reads only the project's stored count; the list (opened on demand) also gets the groups.
export type ReviewSummary = { count: number; groups?: ReviewGroup[] };

export function reviewUrl(projectId: string, withList: boolean): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/review`;
  return withList ? `${base}?list=1` : base;
}

// Groups in REVIEW_SOURCES order, sources with no open item left out.
export function groupReviewItems(sources: readonly ReviewSource[]): ReviewGroup[] {
  const counts = new Map<ReviewSource, number>();
  for (const s of sources) counts.set(s, (counts.get(s) ?? 0) + 1);
  return REVIEW_SOURCES.filter((s) => counts.has(s)).map((s) => ({
    source: s,
    count: counts.get(s) ?? 0,
  }));
}
