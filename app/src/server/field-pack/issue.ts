// EZD-1421 (S22 Field tasks Controls "Issue field pack"; Rules "Needs at least one published task or a sent version";
// 07 field_pack.issued; vault/build/assumptions/EZD-1421.md Settled "Issue rules", "Who gets the notification"): the
// office's Issue field pack, through public.issue_field_pack under the caller's session. The function checks Edit
// field tasks and scope, writes the field_pack_issue, notifies the assigned crew and writes the field_pack.issued
// event_log row in one transaction.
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
  return {
    ok: true,
    value: {
      issueId: a.issue_id,
      issuedAt: a.issued_at,
      modelVersionId: a.model_version_id,
      notified: a.notified,
    },
  };
}
