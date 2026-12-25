// EZD-120a Build step 6 (vault/plans/EZD-120a.md section 1 M5, M6, Decided "parseSaveRequest", "Error mapping";
// section 3 types; 03b rules 1, 5, 6, 9): server-only helpers for the working copy. Writes go through the
// caller's session client to `save_objects` and `create_checkpoint`, which check the switch and scope again.
// EZD-120b Build step 9 (vault/plans/EZD-120b.md Decided "loadModel", "Object read", "canEdit"; 03b rules 1, 5):
// `loadModel` reads the project, its lock generation and its live objects through the session client (RLS).
// EZD-205b Build step 9 (vault/plans/EZD-205b.md Decided "Override check", "saveObjects order"; S02 Events;
// Q-0570): a room whose closure override is new or changed must name the saving user; the stored rows are read for
// those rooms only.
// EZD-294 Build step 6 (vault/plans/EZD-294.md Decided "loadModel numbers", "Saved number"; Q-0625 (a); Q-0629 (b)):
// the load answers each key's highest number of live and deleted rows; a save answers each saved object's number.
// EZD-219 Build step 5 (vault/plans/EZD-219.md section 3): the load answers the project's plan scale; `setPlanScale`.
// EZD-214: the load answers the project's phase view (`phaseDefault`); `setPhaseDefault`.
// EZD-234 Build (Q-0704 03-data-model row 3 "File references are checked on save"): one generic pass over every
// source_file id the saved objects hold (`fileRefs`), read through the caller's client: each must name a row of this
// project, of a kind the field allows, whose upload has completed; otherwise the object is refused `file_not_found`.
// EZD-215 (07 Q-0708): a save answers the engineer note events it raises (`engineerNoteEvents`); the route emits them.
import {
  CURRENT_SCHEMA_VERSION,
  fileRefs,
  NO_NUMBERS,
  parseStoredObject,
  raiseNumberHighs,
  type ClosureOverride,
  type EngineerNoteData,
  type FileRef,
  type ModelObject,
  type ObjectIssue,
} from '@ezdraft/geometry';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { LoadedObject, ModelLoad } from '../../lib/outbox/model-api';
import { effectiveDefaults } from '../../lib/defaults/values';
import { projectEdition } from '../../lib/code-edition/edition-rules';
import { loadTenantDefaults, projectCopyOf } from '../defaults/defaults';
import { planScaleFromSettings, type PlanScale } from '../../lib/plan/plan-scale';
import { phaseViewOf, type PhaseView } from '../../lib/plan/phase-view';
import { originalLayoutOf } from '../../lib/plan/original-layout';
import type { Database, Json } from '../db/database.types';
import { ipadDrawingOf } from '../../lib/profile/profile';
import { can, type PermissionContext } from '../permissions';
import { readSourceFileRefs, type StoredFileRef } from '../storage/source-files';

export type ObjectChange =
  | { id: string; baseSeq: number; deleted: true }
  | {
      id: string;
      baseSeq: number;
      deleted: false;
      type: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };

// EZD-299a Build step 7 (vault/plans/EZD-299a.md Decided D-Resolves): `resolves` names the caller's recorded
// refused changes this save settles; the save then answers which of them it removed.
// EZD-5605 (Q-0638 gap 11): `assistant: true` marks a save of an accepted Assistant change; only the literal true.
export type SaveRequest = {
  lockEpoch: number;
  changes: ObjectChange[];
  resolves?: string[];
  assistant?: true;
};

export type SaveResult =
  | {
      ok: true;
      tenantId: string;
      objects: { id: string; updatedSeq: number; number?: number }[];
      overridden: { roomId: string; gapIn: number }[];
      // EZD-215: the engineer note events this save raises, in change order.
      engineer: EngineerNoteEvent[];
      resolved?: string[];
    }
  | {
      ok: false;
      code: 'permission_denied' | 'project_not_found' | 'invalid_input' | 'stale_lock_epoch';
    }
  | { ok: false; code: 'save_conflict'; conflicts: { id: string; serverSeq: number }[] }
  | { ok: false; code: 'invalid_object'; invalid: ObjectIssue[] };

export type CheckpointResult =
  { ok: true; versionId: string } | { ok: false; code: 'permission_denied' | 'project_not_found' };

// Decided "Seq type": updated_seq is a PostgreSQL integer.
const SEQ_MAX = 2147483647;

// EZD-299a Build step 7: the two branches of the change schema, exported for the record route.
export const deleteChangeSchema = z.strictObject({
  id: z.uuid(),
  baseSeq: z.number().int().min(1).max(SEQ_MAX),
  deleted: z.literal(true),
});

export const upsertChangeSchema = z.strictObject({
  id: z.uuid(),
  baseSeq: z.number().int().min(0).max(SEQ_MAX),
  deleted: z.literal(false),
  type: z.string().regex(/^[a-z][a-z0-9_]*$/),
  schemaVersion: z.number().int().min(1),
  data: z.record(z.string(), z.unknown()),
});

const changeSchema = z.discriminatedUnion('deleted', [deleteChangeSchema, upsertChangeSchema]);

const requestSchema = z.strictObject({
  lockEpoch: z.number().int().min(0),
  changes: z.array(changeSchema).min(1),
  resolves: z.array(z.uuid()).min(1).optional(),
  assistant: z.literal(true).optional(),
});

export function parseSaveRequest(body: unknown): SaveRequest | null {
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return null;
  const ids = new Set(parsed.data.changes.map((c) => c.id.toLowerCase()));
  if (ids.size !== parsed.data.changes.length) return null;
  // EZD-299a Decided D-Resolves: 1 to changes.length ids, no repeats (case-insensitive).
  const { resolves } = parsed.data;
  if (resolves !== undefined) {
    if (resolves.length > parsed.data.changes.length) return null;
    if (new Set(resolves.map((r) => r.toLowerCase())).size !== resolves.length) return null;
  }
  return parsed.data;
}

type SavedJson = {
  status: 'saved';
  tenant_id: string;
  objects: { object_id: string; updated_seq: number; number: number | null }[];
  resolved?: string[];
};
type ConflictJson = { status: 'conflict'; conflicts: { object_id: string; server_seq: number }[] };
type StaleJson = { status: 'stale_lock_epoch' };

// Decided "Override check": `stored` is keyed by lower-case id; `null` = a row with no override (or deleted, not a
// room, unreadable); no key = no row.
export function closureOverrideCheck(
  rooms: readonly { id: string; override: ClosureOverride | null }[],
  stored: ReadonlyMap<string, ClosureOverride | null>,
  appUserId: string,
): { invalid: ObjectIssue[]; overridden: { roomId: string; gapIn: number }[] } {
  const invalid: ObjectIssue[] = [];
  const overridden: { roomId: string; gapIn: number }[] = [];
  for (const { id, override } of rooms) {
    if (override === null) continue;
    const s = stored.get(id.toLowerCase());
    const unchanged =
      s !== undefined &&
      s !== null &&
      s.who.toLowerCase() === override.who.toLowerCase() &&
      s.when === override.when &&
      s.gap.x === override.gap.x &&
      s.gap.y === override.gap.y;
    if (unchanged) continue;
    if (override.who.toLowerCase() !== appUserId.toLowerCase())
      invalid.push({ id, issue: 'override_other_user' });
    else overridden.push({ roomId: id, gapIn: Math.hypot(override.gap.x, override.gap.y) });
  }
  return { invalid, overridden };
}

// L-061: the most ids one stored-row read names.
const OVERRIDE_READ_CHUNK = 100;

// EZD-215 (07 Q-0708; AC-EZD-215-5): a saved note with no stored row (or a deleted one) raises
// wall.engineer_required; a note whose "Engineer letter on file" goes from unticked (or new) to ticked raises
// wall.engineer_note_attached. `stored` is keyed by lower-case id: the stored letterOnFile, or null for a deleted or
// unreadable row; no key = no row.
export type EngineerNoteEvent = {
  name: 'wall.engineer_required' | 'wall.engineer_note_attached';
  wallId: string;
  noteId: string;
  fileId: string | null;
};

export function engineerNoteEvents(
  notes: readonly { id: string; data: EngineerNoteData }[],
  stored: ReadonlyMap<string, boolean | null>,
): EngineerNoteEvent[] {
  const out: EngineerNoteEvent[] = [];
  for (const { id, data } of notes) {
    const s = stored.get(id.toLowerCase());
    const payload = { wallId: data.attributes.wallId, noteId: id, fileId: data.attributes.fileId };
    if (s === undefined || s === null) out.push({ name: 'wall.engineer_required', ...payload });
    if (data.attributes.letterOnFile && s !== true)
      out.push({ name: 'wall.engineer_note_attached', ...payload });
  }
  return out;
}

// `files` is keyed by lower-case source_file id; a missing key is a row the caller cannot read or that does not exist.
// One issue per object, in object order.
export function fileRefCheck(
  objects: readonly { id: string; refs: readonly FileRef[] }[],
  files: ReadonlyMap<string, StoredFileRef>,
  projectId: string,
): ObjectIssue[] {
  const invalid: ObjectIssue[] = [];
  for (const { id, refs } of objects) {
    const bad = refs.some((r) => {
      const f = files.get(r.fileId.toLowerCase());
      return (
        f === undefined ||
        f.projectId.toLowerCase() !== projectId.toLowerCase() ||
        !f.uploaded ||
        !r.kinds.includes(f.kind)
      );
    });
    if (bad) invalid.push({ id, issue: 'file_not_found' });
  }
  return invalid;
}

export async function saveObjects(
  client: SupabaseClient<Database>,
  projectId: string,
  req: SaveRequest,
  appUserId: string,
): Promise<SaveResult> {
  // EZD-202 Decided "Save check": every upserted object is parsed before the rpc; any issue refuses the whole
  // save, issues in change order. A parsed object is sent as parsed, at the current schema version.
  const invalid: ObjectIssue[] = [];
  const parsedObjects: ModelObject[] = [];
  const checked = req.changes.map((c): ObjectChange => {
    if (c.deleted) return c;
    const parsed = parseStoredObject({
      id: c.id,
      type: c.type,
      schema_version: c.schemaVersion,
      data: c.data,
    });
    if (!parsed.ok) {
      invalid.push(parsed.issue);
      return c;
    }
    parsedObjects.push(parsed.object);
    return { ...c, schemaVersion: CURRENT_SCHEMA_VERSION, data: parsed.object.data };
  });
  if (invalid.length > 0) return { ok: false, code: 'invalid_object', invalid };

  // EZD-234: the file reference check, before the rpc.
  const withRefs = parsedObjects
    .map((o) => ({ id: o.id, refs: fileRefs(o) }))
    .filter((o) => o.refs.length > 0);
  if (withRefs.length > 0) {
    const ids = [...new Set(withRefs.flatMap((o) => o.refs.map((r) => r.fileId.toLowerCase())))];
    const bad = fileRefCheck(withRefs, await readSourceFileRefs(client, ids), projectId);
    if (bad.length > 0) return { ok: false, code: 'invalid_object', invalid: bad };
  }

  // EZD-205b Decided "saveObjects order": the stored rows of rooms with an override, read before the rpc.
  const rooms = checked.flatMap((c) =>
    !c.deleted && c.type === 'room' && c.data.closureOverride !== null
      ? [{ id: c.id, override: c.data.closureOverride as ClosureOverride }]
      : [],
  );
  let overridden: { roomId: string; gapIn: number }[] = [];
  if (rooms.length > 0) {
    const stored = new Map<string, ClosureOverride | null>();
    for (let i = 0; i < rooms.length; i += OVERRIDE_READ_CHUNK) {
      const chunk = rooms.slice(i, i + OVERRIDE_READ_CHUNK).map((r) => r.id);
      const { data, error } = await client
        .from('model_object')
        .select('object_id, type, schema_version, data, deleted')
        .eq('project_id', projectId)
        .in('object_id', chunk);
      if (error) throw error;
      for (const row of data) {
        const key = row.object_id.toLowerCase();
        if (row.deleted) {
          stored.set(key, null);
          continue;
        }
        const parsed = parseStoredObject({
          id: row.object_id,
          type: row.type,
          schema_version: row.schema_version,
          data: row.data,
        });
        stored.set(
          key,
          parsed.ok && parsed.object.type === 'room' ? parsed.object.data.closureOverride : null,
        );
      }
    }
    const check = closureOverrideCheck(rooms, stored, appUserId);
    if (check.invalid.length > 0)
      return { ok: false, code: 'invalid_object', invalid: check.invalid };
    overridden = check.overridden;
  }

  // EZD-215: the stored rows of the saved engineer notes, read before the rpc.
  const notes = parsedObjects.flatMap((o) =>
    o.type === 'engineer_note' ? [{ id: o.id, data: o.data }] : [],
  );
  let engineer: EngineerNoteEvent[] = [];
  if (notes.length > 0) {
    const stored = new Map<string, boolean | null>();
    for (let i = 0; i < notes.length; i += OVERRIDE_READ_CHUNK) {
      const chunk = notes.slice(i, i + OVERRIDE_READ_CHUNK).map((n) => n.id);
      const { data, error } = await client
        .from('model_object')
        .select('object_id, type, schema_version, data, deleted')
        .eq('project_id', projectId)
        .in('object_id', chunk);
      if (error) throw error;
      for (const row of data) {
        const parsed = row.deleted
          ? null
          : parseStoredObject({
              id: row.object_id,
              type: row.type,
              schema_version: row.schema_version,
              data: row.data,
            });
        stored.set(
          row.object_id.toLowerCase(),
          parsed?.ok && parsed.object.type === 'engineer_note'
            ? parsed.object.data.attributes.letterOnFile
            : null,
        );
      }
    }
    engineer = engineerNoteEvents(notes, stored);
  }

  const changes = checked.map((c) =>
    c.deleted
      ? { id: c.id, base_seq: c.baseSeq, deleted: true }
      : {
          id: c.id,
          base_seq: c.baseSeq,
          deleted: false,
          type: c.type,
          schema_version: c.schemaVersion,
          data: c.data,
        },
  );
  // EZD-299a Build step 7: a save that settles recorded refused changes removes them in the same transaction.
  const { data, error } =
    req.resolves === undefined
      ? await client.rpc('save_objects', {
          p_project: projectId,
          p_lock_epoch: req.lockEpoch,
          p_changes: changes as Json,
        })
      : await client.rpc('save_objects_resolving', {
          p_project: projectId,
          p_lock_epoch: req.lockEpoch,
          p_changes: changes as Json,
          p_resolves: req.resolves,
        });
  if (error) {
    // EZD-202 M1: the deferred level check names the object at fault in `details`.
    if (error.code === '23503' && error.message === 'level_not_found') {
      return {
        ok: false,
        code: 'invalid_object',
        invalid: [{ id: error.details, issue: 'level_not_found' }],
      };
    }
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const result = data as SavedJson | ConflictJson | StaleJson | null;
  if (result?.status === 'saved') {
    return {
      ok: true,
      tenantId: result.tenant_id,
      objects: result.objects.map((o) =>
        typeof o.number === 'number'
          ? { id: o.object_id, updatedSeq: o.updated_seq, number: o.number }
          : { id: o.object_id, updatedSeq: o.updated_seq },
      ),
      overridden,
      engineer,
      ...(result.resolved === undefined ? {} : { resolved: result.resolved }),
    };
  }
  if (result?.status === 'conflict') {
    return {
      ok: false,
      code: 'save_conflict',
      conflicts: result.conflicts.map((c) => ({ id: c.object_id, serverSeq: c.server_seq })),
    };
  }
  if (result?.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  throw new Error('save_objects_unexpected_result');
}

export async function createCheckpoint(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<CheckpointResult> {
  const { data, error } = await client.rpc('create_checkpoint', { p_project: projectId });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    throw error;
  }
  if (typeof data !== 'string') throw new Error('create_checkpoint_unexpected_result');
  return { ok: true, versionId: data };
}

// EZD-219 step 5: the project's plan scale through set_plan_scale (definer; 42501, P0002, 22023).
export async function setPlanScale(
  client: SupabaseClient<Database>,
  projectId: string,
  scale: PlanScale,
): Promise<
  { ok: true } | { ok: false; code: 'permission_denied' | 'project_not_found' | 'invalid_input' }
> {
  const { error } = await client.rpc('set_plan_scale', { p_project: projectId, p_scale: scale });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true };
}

// EZD-214 (03 Q-0664 "View default"): the project's phase view through set_phase_default (definer; 42501,
// P0002, 22023).
export async function setPhaseDefault(
  client: SupabaseClient<Database>,
  projectId: string,
  phase: PhaseView,
): Promise<
  { ok: true } | { ok: false; code: 'permission_denied' | 'project_not_found' | 'invalid_input' }
> {
  const { error } = await client.rpc('set_phase_default', { p_project: projectId, p_phase: phase });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  return { ok: true };
}

// supabase/config.toml max_rows: the most rows one select returns.
const LOAD_PAGE = 1000;

type ObjectRow = {
  object_id: string;
  type: string;
  schema_version: number;
  data: Json;
  updated_seq: number;
};

type NumberRow = { object_id: string; type: string; number: unknown; kind: string | null };

// The lock_epoch of a read_edit_lock answer, 0 when there is none.
function lockEpochOf(data: unknown): number {
  const v = (data as { lock_epoch?: unknown } | null)?.lock_epoch;
  const n = Number(v ?? 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

export async function loadModel(
  client: SupabaseClient<Database>,
  projectId: string,
  ctx: PermissionContext,
): Promise<ModelLoad | null> {
  const page = async (after: string | null): Promise<ObjectRow[]> => {
    const base = client
      .from('model_object')
      .select('object_id, type, schema_version, data, updated_seq')
      .eq('project_id', projectId)
      .eq('deleted', false);
    const { data, error } = await (after === null ? base : base.gt('object_id', after))
      .order('object_id')
      .limit(LOAD_PAGE);
    if (error) throw error;
    return data;
  };

  // Decided "loadModel numbers": the number and kind of each deleted wall and opening, paged as `page()`.
  const deletedPage = async (after: string | null): Promise<NumberRow[]> => {
    const base = client
      .from('model_object')
      .select('object_id, type, number:data->attributes->number, kind:data->attributes->>kind')
      .eq('project_id', projectId)
      .eq('deleted', true)
      .in('type', ['wall', 'opening']);
    const { data, error } = await (after === null ? base : base.gt('object_id', after))
      .order('object_id')
      .limit(LOAD_PAGE);
    if (error) throw error;
    return data as unknown as NumberRow[];
  };

  // EZD-223: the viewer's own iPad drawing setting rides with the load for the Sketch tool.
  const [project, lock, firstPage, firstDeleted, me, companyDefaults, lastSent, cleanupDue, lastIssued, tenant] =
    await Promise.all([
      client
        .from('project')
        .select(
          'id, name, tenant_id, settings, phase_default, original_version_id, original_reopened, code_edition, permit_application_date, created_at, customer!project_customer_fk(name)',
        )
        .eq('id', projectId)
        .maybeSingle(),
      // EZD-125 (Q-0697 03 "every lock read"): through read_edit_lock, so opening a project applies an expired
      // request first; a project out of scope (P0002) reads as no lock and the project read answers null.
      client.rpc('read_edit_lock', { p_project: projectId }),
      page(null),
      deletedPage(null),
      client.from('app_user').select('ipad_input_mode').eq('id', ctx.appUserId).maybeSingle(),
      // EZD-116 (Q-0697 03): the company defaults ride with the load.
      loadTenantDefaults(client),
      // EZD-121 (Q-0700 05): the newest sent version's number, for the header label.
      client
        .from('model_version')
        .select('version_no')
        .eq('project_id', projectId)
        .eq('is_sent', true)
        .order('version_no', { ascending: false })
        .limit(1)
        .maybeSingle(),
      // EZD-123 (Q-0700 05 "Cleanup sheet"): whether a working row is up for cleanup, so the editor reads the sheet's
      // rows only then.
      client
        .from('model_version')
        .select('id')
        .eq('project_id', projectId)
        .eq('is_sent', false)
        .eq('is_snapshot', false)
        .not('cleanup_shown_at', 'is', null)
        .limit(1),
      // EZD-717 (board S13Sheets header "Working copy · Rev 0 issued"): the newest issued revision's number.
      client
        .from('permit_revision')
        .select('rev_no')
        .eq('project_id', projectId)
        .order('rev_no', { ascending: false })
        .limit(1)
        .maybeSingle(),
      // EZD-2118 (Q-0765): the company's code edition default, for a project with no edition of its own.
      client.from('tenant').select('code_edition').maybeSingle(),
    ]);
  if (project.error) throw project.error;
  if (tenant.error) throw tenant.error;
  if (cleanupDue.error) throw cleanupDue.error;
  if (lastSent.error) throw lastSent.error;
  if (lastIssued.error) throw lastIssued.error;
  if (lock.error && lock.error.code !== 'P0002') throw lock.error;
  if (me.error) throw me.error;
  if (project.data === null) return null;

  const rows = [...firstPage];
  let last = firstPage;
  while (last.length === LOAD_PAGE) {
    last = await page(last[last.length - 1].object_id);
    rows.push(...last);
  }

  const deleted = [...firstDeleted];
  let lastDeleted = firstDeleted;
  while (lastDeleted.length === LOAD_PAGE) {
    lastDeleted = await deletedPage(lastDeleted[lastDeleted.length - 1].object_id);
    deleted.push(...lastDeleted);
  }

  const numberHighs = raiseNumberHighs(NO_NUMBERS, [
    ...rows.map((r) => ({ type: r.type, data: r.data })),
    ...deleted.map((r) => ({
      type: r.type,
      data: { attributes: { kind: r.kind, number: r.number } },
    })),
  ]);

  const objects: LoadedObject[] = [];
  const invalid: ObjectIssue[] = [];
  for (const r of rows) {
    const parsed = parseStoredObject({
      id: r.object_id,
      type: r.type,
      schema_version: r.schema_version,
      data: r.data,
    });
    if (!parsed.ok) {
      invalid.push(parsed.issue);
      continue;
    }
    objects.push({
      id: r.object_id,
      updatedSeq: r.updated_seq,
      type: r.type,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data,
    });
  }

  return {
    project: {
      id: project.data.id,
      name: project.data.name,
      clientName: project.data.customer?.name ?? null,
      planScale: planScaleFromSettings(project.data.settings),
      phaseDefault: phaseViewOf(project.data.phase_default),
      // EZD-3038b (AC-EZD-3038b-2): the Original layout step's state, so it survives a reload.
      originalLayout: originalLayoutOf({
        versionId: project.data.original_version_id,
        reopened: project.data.original_reopened,
      }),
      // Absent before any send (the header reads "Working copy").
      ...(lastSent.data?.version_no == null ? {} : { versionNo: lastSent.data.version_no }),
      // EZD-717: absent before Rev 0.
      ...(lastIssued.data == null ? {} : { revNo: lastIssued.data.rev_no }),
      // EZD-123: present only when a working row is up for cleanup.
      ...(cleanupDue.data.length > 0 ? { cleanupDue: true } : {}),
    },
    viewer: {
      appUserId: ctx.appUserId,
      tenantId: project.data.tenant_id,
      membershipId: ctx.membershipId,
      canEdit: can(ctx, 'edit_model', { projectId }),
      ipadDrawing: ipadDrawingOf(me.data?.ipad_input_mode ?? null),
    },
    lockEpoch: lockEpochOf(lock.data),
    objects,
    invalid,
    numberHighs,
    defaults: effectiveDefaults(companyDefaults, projectCopyOf(project.data.settings)),
    // EZD-2118 (Q-0765): the edition the code check runs with (server/code-check/check-run.ts), for the status bar.
    codeEdition: projectEdition(project.data.code_edition, tenant.data?.code_edition ?? null, {
      permitDate: project.data.permit_application_date,
      createdAt: project.data.created_at,
    }),
  };
}
