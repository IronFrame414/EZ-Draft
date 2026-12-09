// EZD-1420 (S22 Field tasks Data shown, Controls, Permissions; Decisions 2 "the office reviews before publishing";
// AC-EZD-1420-1 "AI drafts ... stay hidden from crew until published"): the office's task list and its writes, under
// the member's session. The list holds drafts only for a caller with Edit field tasks: field_task's RLS lets every
// project member read every row, so hiding drafts from crew is this read path's job (20261121150000). The writes go
// through the definer functions of 20261206200000_field_task_office.sql; their refusals map by code.
// EZD-1502: with Edit field tasks the list adds spanishPending, the Issue confirm's count: published and done tasks
// with no Spanish while an active member who can see the project reads Spanish (the rule of the field pack PDF
// languages, 20261208231100_field_pack_pdf.sql), read under the caller's session (members read their company's
// memberships, the project's listed members and their people).
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../db/database.types';
import type {
  FieldTasksList,
  LastIssue,
  OfficeTask,
  OfficeTaskStatus,
} from '../../lib/field-tasks/office';
import { templateOf, type TaskTemplate } from '../../lib/field-tasks/templates';

type Client = SupabaseClient<Database>;

export const TASK_TEXT_MAX = 1000;
export const LINKS_MAX = 200;

const isStatus = (s: string): s is OfficeTaskStatus =>
  s === 'draft' || s === 'published' || s === 'done';

/** EZD-1502: an active member of the caller's company who can see the project reads Spanish. */
async function spanishReaderAssigned(client: Client, projectId: string): Promise<boolean> {
  const [members, listed] = await Promise.all([
    client.from('membership').select('id, user_id, scope').eq('status', 'active').limit(5000),
    client.from('membership_project').select('membership_id').eq('project_id', projectId).limit(5000),
  ]);
  if (members.error) throw members.error;
  if (listed.error) throw listed.error;
  const onProject = new Set(listed.data.map((r) => r.membership_id));
  const users = members.data
    .filter((m) => m.scope === 'all' || onProject.has(m.id))
    .map((m) => m.user_id)
    .filter((u): u is string => u !== null);
  if (users.length === 0) return false;
  const { data, error } = await client
    .from('app_user')
    .select('id')
    .in('id', users)
    .eq('language', 'es')
    .limit(1);
  if (error) throw error;
  return data.length > 0;
}

/** Null when the project is missing or out of the caller's scope. */
export async function readOfficeTasks(
  client: Client,
  projectId: string,
  canEdit: boolean,
): Promise<FieldTasksList | null> {
  const [project, rows, templates, issue, sent, spanish] = await Promise.all([
    client.from('project').select('id').eq('id', projectId).maybeSingle(),
    client
      .from('field_task')
      .select(
        'id, room_id, room, phase, phase_position, position, text_en, text_es, status, linked_objects, photos, done_by, done_at, job_id',
      )
      .eq('project_id', projectId)
      .in('status', canEdit ? ['draft', 'published', 'done'] : ['published', 'done'])
      .order('phase_position', { ascending: true })
      .order('position', { ascending: true })
      .order('id', { ascending: true })
      .limit(5000),
    client.from('library_item').select('data').eq('kind', 'task_template'),
    client
      .from('field_pack_issue')
      .select('issued_at, issued_by, model_version_id')
      .eq('project_id', projectId)
      .order('issued_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    // EZD-1421: Issue field pack needs a published task or a sent version (S22 Controls).
    client
      .from('model_version')
      .select('id')
      .eq('project_id', projectId)
      .eq('is_sent', true)
      .limit(1),
    // EZD-1502: whether an assigned member reads Spanish (Edit field tasks only).
    canEdit ? spanishReaderAssigned(client, projectId) : Promise.resolve(false),
  ]);
  if (project.error) throw project.error;
  if (project.data === null) return null;
  if (rows.error) throw rows.error;
  if (templates.error) throw templates.error;
  if (issue.error) throw issue.error;
  if (sent.error) throw sent.error;
  const spanishPending = spanish
    ? rows.data.filter((r) => r.status !== 'draft' && !r.text_es?.trim()).length
    : 0;

  const userIds = new Set<string>();
  for (const r of rows.data) if (r.done_by !== null) userIds.add(r.done_by);
  if (issue.data?.issued_by) userIds.add(issue.data.issued_by);
  const [names, version] = await Promise.all([
    userIds.size === 0
      ? Promise.resolve(new Map<string, string>())
      : client
          .from('app_user')
          .select('id, name')
          .in('id', [...userIds])
          .then(({ data, error }) => {
            if (error) throw error;
            const m = new Map<string, string>();
            for (const u of data) if (u.name?.trim()) m.set(u.id, u.name.trim());
            return m;
          }),
    issue.data === null
      ? Promise.resolve(null)
      : client
          .from('model_version')
          .select('version_no')
          .eq('id', issue.data.model_version_id)
          .maybeSingle()
          .then(({ data, error }) => {
            if (error) throw error;
            return data?.version_no ?? null;
          }),
  ]);

  const tasks: OfficeTask[] = [];
  for (const r of rows.data) {
    if (!isStatus(r.status)) continue;
    tasks.push({
      id: r.id,
      roomId: r.room_id,
      room: r.room,
      phase: r.phase,
      phasePosition: r.phase_position,
      position: r.position,
      textEn: r.text_en,
      status: r.status,
      linkedObjects: Array.isArray(r.linked_objects)
        ? r.linked_objects.filter((x): x is string => typeof x === 'string')
        : [],
      photos: Array.isArray(r.photos) ? r.photos.length : 0,
      done:
        r.status === 'done'
          ? { by: r.done_by === null ? null : (names.get(r.done_by) ?? null), at: r.done_at ?? '' }
          : null,
      fromAi: r.job_id !== null,
    });
  }
  const lastIssue: LastIssue | null =
    issue.data === null
      ? null
      : {
          issuedAt: issue.data.issued_at,
          by: issue.data.issued_by === null ? null : (names.get(issue.data.issued_by) ?? null),
          versionNo: version,
        };
  return {
    canEdit,
    tasks,
    templates: templates.data
      .map((row) => templateOf(row.data))
      .filter((t): t is TaskTemplate => t !== null),
    lastIssue,
    hasSentVersion: sent.data.length > 0,
    ...(canEdit ? { spanishPending } : {}),
  };
}

export type WriteRefusal =
  'permission_denied' | 'project_not_found' | 'task_not_found' | 'invalid_input';

export type WriteResult<T> = { ok: true; value: T } | { ok: false; code: WriteRefusal };

function refusal(error: { code?: string; message?: string }): WriteRefusal | null {
  if (error.code === '42501') return 'permission_denied';
  if (error.code === 'P0002')
    return error.message === 'task_not_found' ? 'task_not_found' : 'project_not_found';
  if (error.code === '22023') return 'invalid_input';
  return null;
}

async function run<T>(
  call: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>,
  read: (data: unknown) => T,
): Promise<WriteResult<T>> {
  const { data, error } = await call;
  if (error) {
    const code = refusal(error);
    if (code === null) throw error;
    return { ok: false, code };
  }
  return { ok: true, value: read(data) };
}

export const addBodySchema = z
  .object({
    roomId: z.uuid(),
    room: z.string().max(120),
    phase: z.string().max(60),
    phasePosition: z.number().int().min(0).max(100),
    text: z.string().max(4000),
  })
  .strict();

export const updateBodySchema = z
  .object({
    text: z.string().max(4000).optional(),
    linkedObjects: z.array(z.string().min(1).max(64)).max(LINKS_MAX).optional(),
    position: z.number().int().min(0).max(5000).optional(),
  })
  .strict();

export const publishBodySchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(2000).optional() })
  .strict();

export function addFieldTask(
  client: Client,
  projectId: string,
  body: z.infer<typeof addBodySchema>,
): Promise<WriteResult<string>> {
  return run(
    client.rpc('add_field_task', {
      p_project: projectId,
      p_room_id: body.roomId,
      p_room: body.room.trim(),
      p_phase: body.phase.trim(),
      p_phase_position: body.phasePosition,
      p_text: body.text.trim(),
    }),
    (d) => z.uuid().parse(d),
  );
}

/** The inspector's text and links, then the move, each when given. */
export async function updateFieldTask(
  client: Client,
  projectId: string,
  taskId: string,
  body: z.infer<typeof updateBodySchema>,
): Promise<WriteResult<null>> {
  if (body.text !== undefined || body.linkedObjects !== undefined) {
    const r = await run(
      client.rpc('update_field_task', {
        p_project: projectId,
        p_task: taskId,
        // A null argument leaves the field as it is (the generated types do not know that).
        p_text: (body.text?.trim() ?? null) as string,
        p_links: (body.linkedObjects ?? null) as string[],
      }),
      () => null,
    );
    if (!r.ok) return r;
  }
  if (body.position !== undefined) {
    return run(
      client.rpc('move_field_task', {
        p_project: projectId,
        p_task: taskId,
        p_position: body.position,
      }),
      () => null,
    );
  }
  return { ok: true, value: null };
}

export function deleteFieldTask(
  client: Client,
  projectId: string,
  taskId: string,
): Promise<WriteResult<null>> {
  return run(client.rpc('delete_field_task', { p_project: projectId, p_task: taskId }), () => null);
}

/** Publish selected (ids) or every draft (no ids); the number published. */
export function publishFieldTasks(
  client: Client,
  projectId: string,
  ids: readonly string[] | undefined,
): Promise<WriteResult<number>> {
  return run(
    client.rpc('publish_field_tasks', {
      p_project: projectId,
      p_ids: (ids === undefined ? null : [...ids]) as string[],
    }),
    (d) => z.number().int().parse(d),
  );
}
