// EZD-1404 (S17 Layout, Controls "Revision badge", "Project title / subtitle", "Room chips", Tabs; States "No set
// sent yet"; 03d field_pack_issue): what the phone's field pack shows, read through the caller's session client and
// RLS. The pack is the project's newest field_pack_issue; its version's rooms give the room chips. Null when the
// project is missing or out of the caller's scope; `pack` null when no field pack has been issued yet.
// EZD-1409 (S17 Tab: Tasks "Task list grouped by trade phase"; Task row; S22 Decisions 2 drafts stay hidden from
// crew): the issue's tasks, read live so checks show, published and done only, in phase order then task order, with
// the name of who checked each done one. The open count is the published ones.
// EZD-1405 (S17 Tab: Plan, Tab: 3D; Data shown "Selected finishes (no prices)"): the issue's version objects, so the
// phone draws the plan and the 3D view (offline too, from its stored copy), and the names of the catalog finishes
// they name. Names only: no cost or price column is read.
// EZD-1406 (S17 Tab: Measure; Tolerance notice "Tolerance = the one company tolerance in 15d"): the Measure tab's snap
// targets (field-pack/measure-targets.ts) and the company's effective Measurement tolerance (1/2" while Not set, the
// helper Import review and Field measure use), sent with the pack so the tab works offline.
// EZD-1410 (S17 Photo pin; Layers "Photo pins"): the project's photo pins (field_pin of kind note, oldest first) with
// the placer's name, so the plan draws them offline; the photo itself is read on a tap (field-pins/<pin>/photo).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type {
  FieldPack,
  FieldPackModel,
  FieldPackObject,
  FieldPackPin,
  FieldPackRoom,
  FieldPackTask,
  FieldPackView,
} from '../../field-pack/types';
import { fieldPlanData, parseObjects, type KeynoteSpanish } from '../../field-pack/plan/plan-drawing';
import { measureTargets } from '../../field-pack/measure-targets';
import { effectiveValue } from '../../lib/defaults/values';
import { reviewTolerance } from '../../lib/imports/review-conflicts';
import { loadTenantDefaults } from '../defaults/defaults';
import { normalizePhrase } from '../translation/store';
import { readVersion } from '../versions/versions';

export type { FieldPack, FieldPackRoom, FieldPackTask, FieldPackView };

type Client = SupabaseClient<Database>;

export async function readFieldPack(client: Client, projectId: string): Promise<FieldPackView | null> {
  const project = await client
    .from('project')
    .select('name, client_name')
    .eq('id', projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;
  const base = {
    projectName: project.data.name,
    clientName: project.data.client_name?.trim() ? project.data.client_name.trim() : null,
  };
  const issue = await client
    .from('field_pack_issue')
    .select('id, model_version_id, task_ids, issued_at, note')
    .eq('project_id', projectId)
    .order('issued_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (issue.error) throw issue.error;
  if (issue.data === null) return { ...base, pack: null };
  const version = await client
    .from('model_version')
    .select('version_no')
    .eq('id', issue.data.model_version_id)
    .maybeSingle();
  if (version.error) throw version.error;
  const doc = await readVersion(client, projectId, issue.data.model_version_id);
  const rooms: FieldPackRoom[] = [];
  for (const o of doc?.doc.objects ?? []) {
    if (o.type !== 'room') continue;
    const name = (o.data as { attributes?: { name?: unknown } }).attributes?.name;
    if (typeof name === 'string' && name !== '') rooms.push({ id: o.id, name });
  }
  const objects: FieldPackObject[] = (doc?.doc.objects ?? []).map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: o.schemaVersion,
    data: o.data,
  }));
  const [tasks, finishNames, defaults, pins, keynoteEs] = await Promise.all([
    readTasks(client, projectId, issue.data.task_ids),
    readFinishNames(client, objects),
    loadTenantDefaults(client),
    readPins(client, projectId),
    readKeynoteSpanish(client, issue.data.id),
  ]);
  // EZD-1405: the Plan tab's drawing is built here, so the phone's first download holds no drawing code.
  // EZD-1406: so are the Measure tab's snap targets.
  const model: FieldPackModel = {
    objects,
    finishNames,
    plan: fieldPlanData(objects, finishNames, keynoteEs),
    measure: measureTargets(parseObjects(objects)),
  };
  const no = version.data?.version_no ?? null;
  return {
    ...base,
    pack: {
      issueId: issue.data.id,
      // EZD-1412: the version each queued action names (S17 States "Revision conflict on reconnect").
      modelVersionId: issue.data.model_version_id,
      revision: no === null ? null : { kind: 'version', no },
      issuedAt: issue.data.issued_at,
      note: issue.data.note?.trim() ? issue.data.note.trim() : null,
      rooms,
      openTasks: tasks.filter((t) => t.done === null).length,
      tasks,
      model,
      tolerance: reviewTolerance(effectiveValue('measurement_tolerance', defaults)),
      pins,
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The catalog finish fields of the model (EZD-1007 wall faces, floors and ceilings; beam sets; tops; cabinet items).
const FINISH_KEY = /^(finishItemId|floorFinishItemId|ceilingFinishItemId|finishCatalogItemId|materialItemId|catalogItemId|left|right)$/;

function finishIds(value: unknown, key: string | null, out: Set<string>, inFinish: boolean): void {
  if (typeof value === 'string') {
    if (inFinish && UUID.test(value)) out.add(value.toLowerCase());
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) finishIds(v, key, out, false);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    // `left` and `right` count only inside a wall's finishItemId.
    const finish = k === 'left' || k === 'right' ? key === 'finishItemId' : FINISH_KEY.test(k);
    finishIds(v, k, out, finish);
  }
}

// The names of the catalog items the objects name as finishes, by id (lower case). The caller's catalog only (RLS).
async function readFinishNames(client: Client, objects: readonly FieldPackObject[]): Promise<Record<string, string>> {
  const ids = new Set<string>();
  for (const o of objects) finishIds(o.data, null, ids, false);
  if (ids.size === 0) return {};
  const rows = await client.from('catalog_item').select('id, name').in('id', [...ids]);
  if (rows.error) throw rows.error;
  const out: Record<string, string> = {};
  for (const r of rows.data) if (r.name?.trim()) out[r.id.toLowerCase()] = r.name.trim();
  return out;
}

async function readTasks(client: Client, projectId: string, ids: string[]): Promise<FieldPackTask[]> {
  if (ids.length === 0) return [];
  const rows = await client
    .from('field_task')
    .select(
      'id, room_id, room, phase, phase_position, position, text_en, text_es, status, photos, done_by, done_at',
    )
    .eq('project_id', projectId)
    .in('status', ['published', 'done'])
    .order('phase_position', { ascending: true })
    .order('position', { ascending: true })
    .order('id', { ascending: true });
  if (rows.error) throw rows.error;
  // The issue's tasks only, filtered here so a long id list never goes in the request's address.
  const issued = new Set(ids);
  const mine = rows.data.filter((r) => issued.has(r.id));
  const by = [...new Set(mine.map((r) => r.done_by).filter((u): u is string => u !== null))];
  const names = new Map<string, string>();
  if (by.length > 0) {
    const users = await client.from('app_user').select('id, name').in('id', by);
    if (users.error) throw users.error;
    for (const u of users.data) if (u.name?.trim()) names.set(u.id, u.name.trim());
  }
  return mine.map((r) => ({
    id: r.id,
    roomId: r.room_id,
    room: r.room,
    phase: r.phase,
    phasePosition: r.phase_position,
    position: r.position,
    textEn: r.text_en,
    textEs: r.text_es?.trim() ? r.text_es : null,
    done:
      r.status === 'done'
        ? { by: r.done_by === null ? null : (names.get(r.done_by) ?? null), at: r.done_at ?? '' }
        : null,
    photos: Array.isArray(r.photos) ? r.photos.length : 0,
  }));
}

// EZD-1410: the project's photo pins (kind note), oldest first, with the names of who placed them.
async function readPins(client: Client, projectId: string): Promise<FieldPackPin[]> {
  const rows = await client
    .from('field_pin')
    .select('id, change_id, xy, room_id, note, photo_path, created_by, created_at')
    .eq('project_id', projectId)
    .eq('kind', 'note')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (rows.error) throw rows.error;
  const by = [...new Set(rows.data.map((r) => r.created_by).filter((u): u is string => u !== null))];
  const names = new Map<string, string>();
  if (by.length > 0) {
    const users = await client.from('app_user').select('id, name').in('id', by);
    if (users.error) throw users.error;
    for (const u of users.data) if (u.name?.trim()) names.set(u.id, u.name.trim());
  }
  const out: FieldPackPin[] = [];
  for (const r of rows.data) {
    const xy = r.xy as { x?: unknown; y?: unknown } | null;
    if (typeof xy?.x !== 'number' || typeof xy.y !== 'number') continue;
    out.push({
      id: r.id,
      changeId: r.change_id,
      xy: { x: xy.x, y: xy.y },
      roomId: r.room_id,
      note: r.note,
      photo: r.photo_path !== null,
      by: r.created_by === null ? null : (names.get(r.created_by) ?? null),
      at: r.created_at,
    });
  }
  return out;
}

// EZD-1503 (AC-EZD-1503-1): the Spanish of the issue's detail keynotes, for a Spanish user only (the lookup answers
// nothing for an English one, migration 20261211150000_field_pack_keynotes_es.sql); null when there is none, so the
// details keep their English.
async function readKeynoteSpanish(client: Client, issueId: string): Promise<KeynoteSpanish | null> {
  const rows = await client.rpc('field_pack_keynotes_es', { p_issue: issueId });
  if (rows.error) throw rows.error;
  if (rows.data.length === 0) return null;
  const es = new Map(rows.data.map((r) => [r.phrase_en, r.text_es]));
  return (english) => es.get(normalizePhrase(english));
}
