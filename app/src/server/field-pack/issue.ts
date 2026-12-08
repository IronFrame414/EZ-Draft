// EZD-1421 (S22 Field tasks Controls "Issue field pack"; Rules "Needs at least one published task or a sent version";
// 07 field_pack.issued; vault/build/assumptions/EZD-1421.md Settled "Issue rules", "Who gets the notification"): the
// office's Issue field pack, through public.issue_field_pack under the caller's session. The function checks Edit
// field tasks and scope, writes the field_pack_issue, notifies the assigned crew and writes the field_pack.issued
// event_log row in one transaction.
// EZD-1411 (Settled "Responsibility box", "Offline Save PDF"): the insert also queues the export job that writes the
// issue's PDFs (20261208231100_field_pack_pdf.sql); its id is read back here so the route can log the tick with it.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

export type IssueRefusal = 'permission_denied' | 'project_not_found' | 'nothing_to_issue';

export type IssuedPack = {
  issueId: string;
  issuedAt: string;
  modelVersionId: string;
  notified: number;
  // EZD-1411: the export job writing the issue's PDFs; null when it could not be read back.
  pdfJobId: string | null;
  // The issue's company, for the event's meta.
  tenantId: string | null;
};

export type IssueResult = { ok: true; value: IssuedPack } | { ok: false; code: IssueRefusal };

const answer = z.object({
  issue_id: z.uuid(),
  issued_at: z.string(),
  model_version_id: z.uuid(),
  notified: z.number().int().min(0),
});

export async function issueFieldPack(
  client: Client,
  projectId: string,
  ip: string | null,
): Promise<IssueResult> {
  const { data, error } = await client.rpc('issue_field_pack', {
    p_project: projectId,
    p_ip: ip as string,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === 'P0001' && error.message === 'nothing_to_issue')
      return { ok: false, code: 'nothing_to_issue' };
    throw error;
  }
  const a = answer.parse(data);
  const job = await client.from('field_pack_issue').select('pdf_job_id, tenant_id').eq('id', a.issue_id).maybeSingle();
  if (job.error) throw job.error;
  return {
    ok: true,
    value: {
      issueId: a.issue_id,
      issuedAt: a.issued_at,
      modelVersionId: a.model_version_id,
      notified: a.notified,
      pdfJobId: job.data?.pdf_job_id ?? null,
      tenantId: job.data?.tenant_id ?? null,
    },
  };
}
