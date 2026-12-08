// EZD-1411 (S17 Save PDF; 08 Exports "Field pack | PDF + offline cache | Per-room pages, tasks, in user's language";
// vault/build/assumptions/EZD-1411.md Settled "Pages and size", "Offline Save PDF"): the field pack run of the export
// job, `{ fieldPack: { issueId, languages } }`, queued with every field_pack_issue by the database
// (supabase/migrations/20261208231100_field_pack_pdf.sql).
//
// With the secret key, so every query is filtered by the job's tenant and project. The run:
// 1. The issue (its frozen model version, its task list and time), the project's name and client, and the version's
//    send number.
// 2. The version's objects; each named room is a page: its floor's plan drawing list (planDrawing, as the phone's
//    Plan tab) cut to the room, and the issue's tasks of the room (published or done, phase order then task order).
// 3. One file per language, "{project name} field pack Version N.pdf" ("{project name} paquete de campo Versión N.pdf"),
//    written by pdf-export/field-pack-pdf.ts to the exports bucket at <tenant>/<project>/<job>/field-pack-<lang>.pdf.
// Safe to run twice: the paths are fixed by job and language, written with upsert.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DrawingItem, DrawingList, ModelObject, StoredObject } from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';
import { JobError } from '../errors';
import { packDate, packTitle } from '../../../field-pack/pack-view';
import { parseObjects, planDrawing, pointsBox, type Box } from '../../../field-pack/plan/plan-drawing';
import {
  FIELD_PACK_LANGUAGES,
  fieldPackFileKey,
  fieldPackFileName,
  FIELD_PACK_WORDS,
  fieldPackLabel,
  fieldPackPdfPath,
  fieldPackSubtitle,
  type FieldPackLanguage,
} from '../../field-pack/pdf-file';
import { writeFieldPackPdf, type FieldPackPdfRoom, type FieldPackPdfTask } from '../pdf-export/field-pack-pdf';

type Db = SupabaseClient<Database>;

export { FIELD_PACK_LANGUAGES };
export type FieldPackPdfPayload = { issueId: string; languages: FieldPackLanguage[] };

// The dates print in the company's time zone; the app has no company time zone yet (assumptions EZD-1411).
export const FIELD_PACK_TIME_ZONE = 'America/New_York';
// How far round the room the plan reaches, model inches: the room's walls and their dimension strings.
export const ROOM_REACH_IN = 36;

const lower = (s: string) => s.toLowerCase();

function itemPoints(item: DrawingItem): { x: number; y: number }[] {
  switch (item.kind) {
    case 'line':
      return [item.from, item.to];
    case 'arc':
      return [
        { x: item.center.x - item.radius, y: item.center.y - item.radius },
        { x: item.center.x + item.radius, y: item.center.y + item.radius },
      ];
    case 'fill':
      return item.points;
    case 'hatch':
      return item.boundary;
    case 'text':
      return [item.at];
  }
}

/** The floor's drawing list cut to the items that reach within ROOM_REACH_IN of the room's outline. */
export function roomPlan(objects: readonly ModelObject[], level: string | null, box: Box | null): DrawingList {
  const d = planDrawing(objects, level);
  // A plan item is a drawing item with its Layers group; the PDF prints every group.
  const items: DrawingItem[] = d.items;
  if (box === null) return { level: level ?? '', items, omitted: [] };
  const r = ROOM_REACH_IN;
  const near = (p: { x: number; y: number }) =>
    p.x >= box.minX - r && p.x <= box.maxX + r && p.y >= box.minY - r && p.y <= box.maxY + r;
  return { level: level ?? '', items: items.filter((i) => itemPoints(i).some(near)), omitted: [] };
}

type TaskRow = {
  id: string;
  room_id: string | null;
  room: string;
  phase: string;
  text_en: string;
  text_es: string | null;
  status: string;
};

/** The pack's pages: one per named room, its tasks matched by room id, else by room name; the rest go on the first. */
export function fieldPackRooms(
  stored: readonly StoredObject[],
  tasks: readonly TaskRow[],
  language: FieldPackLanguage,
): FieldPackPdfRoom[] {
  const objects = parseObjects(stored);
  const rooms: { id: string; name: string; level: string; box: Box | null }[] = [];
  for (const o of objects) {
    if (o.type !== 'room') continue;
    const name = o.data.attributes.name;
    if (typeof name !== 'string' || name === '') continue;
    rooms.push({ id: o.id, name, level: o.data.level, box: pointsBox(o.data.geometry.boundary) });
  }
  const textOf = (t: TaskRow): FieldPackPdfTask => ({
    phase: t.phase,
    text: language === 'es' && t.text_es?.trim() ? t.text_es : t.text_en,
    done: t.status === 'done',
  });
  if (rooms.length === 0) {
    const level = objects.find((o) => o.type === 'floor')?.id ?? null;
    return [{ name: null, plan: roomPlan(objects, level, null), tasks: tasks.map(textOf) }];
  }
  const byRoom = new Map<number, FieldPackPdfTask[]>();
  for (const t of tasks) {
    let at = t.room_id === null ? -1 : rooms.findIndex((r) => lower(r.id) === lower(t.room_id!));
    if (at < 0) at = rooms.findIndex((r) => lower(r.name.trim()) === lower(t.room.trim()));
    if (at < 0) at = 0;
    byRoom.set(at, [...(byRoom.get(at) ?? []), textOf(t)]);
  }
  return rooms.map((r, i) => ({
    name: r.name,
    plan: roomPlan(objects, r.level, r.box),
    // Unmatched tasks joined the first room after its own; keep phase order within the page.
    tasks: i === 0 ? stablePhaseOrder(byRoom.get(i) ?? []) : (byRoom.get(i) ?? []),
  }));
}

// Groups a page's tasks by phase in the order each phase first appears, keeping task order inside a phase.
function stablePhaseOrder(tasks: readonly FieldPackPdfTask[]): FieldPackPdfTask[] {
  const phases: string[] = [];
  for (const t of tasks) if (!phases.includes(t.phase)) phases.push(t.phase);
  return phases.flatMap((p) => tasks.filter((t) => t.phase === p));
}

export type FieldPackFile = { name: string; key: string; sheets: string[]; bucket: 'exports'; path: string };

export async function writeFieldPackFiles(
  db: Db,
  input: { tenantId: string; projectId: string; jobId: string; issueId: string; languages: FieldPackLanguage[] },
  deps: { readVersionObjects: (db: Db, t: string, p: string, v: string) => Promise<StoredObject[]> },
): Promise<FieldPackFile[]> {
  const { tenantId, projectId } = input;
  const issue = await db
    .from('field_pack_issue')
    .select('model_version_id, task_ids, issued_at')
    .eq('tenant_id', tenantId)
    .eq('project_id', projectId)
    .eq('id', input.issueId)
    .maybeSingle();
  if (issue.error) throw issue.error;
  if (issue.data === null) throw new JobError('field_pack_not_found', { retry: false });
  const [project, version, objects, taskRows] = await Promise.all([
    db.from('project').select('name, client_name').eq('tenant_id', tenantId).eq('id', projectId).maybeSingle(),
    db
      .from('model_version')
      .select('version_no')
      .eq('tenant_id', tenantId)
      .eq('id', issue.data.model_version_id)
      .maybeSingle(),
    deps.readVersionObjects(db, tenantId, projectId, issue.data.model_version_id),
    issue.data.task_ids.length === 0
      ? Promise.resolve({ data: [] as (TaskRow & { phase_position: number; position: number })[], error: null })
      : db
          .from('field_task')
          .select('id, room_id, room, phase, phase_position, position, text_en, text_es, status')
          .eq('tenant_id', tenantId)
          .eq('project_id', projectId)
          .in('status', ['published', 'done'])
          .order('phase_position', { ascending: true })
          .order('position', { ascending: true })
          .order('id', { ascending: true }),
  ]);
  if (project.error) throw project.error;
  if (version.error) throw version.error;
  if (taskRows.error) throw taskRows.error;
  if (project.data === null) throw new JobError('project_not_found', { retry: false });
  const issued = new Set(issue.data.task_ids);
  const tasks = taskRows.data.filter((t) => issued.has(t.id));
  const no = version.data?.version_no ?? null;
  const files: FieldPackFile[] = [];
  for (const language of input.languages) {
    const label = fieldPackLabel(no, language);
    const name = fieldPackFileName(project.data.name, label, language);
    const subtitle = fieldPackSubtitle(
      language,
      packDate(issue.data.issued_at, language, false, FIELD_PACK_TIME_ZONE),
      label,
    );
    const bytes = await writeFieldPackPdf({
      title: name.replace(/\.pdf$/, ''),
      heading: packTitle(project.data.name, project.data.client_name?.trim() ? project.data.client_name.trim() : null),
      subtitle,
      tasksHeading: FIELD_PACK_WORDS[language].tasks,
      rooms: fieldPackRooms(objects, tasks, language),
    });
    const path = fieldPackPdfPath({ tenant_id: tenantId, project_id: projectId, id: input.jobId }, language);
    const { error } = await db.storage
      .from('exports')
      .upload(path, bytes, { contentType: 'application/pdf', upsert: true });
    if (error) throw new JobError('storage_unavailable', { retry: true });
    files.push({ name, key: fieldPackFileKey(language), sheets: [], bucket: 'exports', path });
  }
  return files;
}
