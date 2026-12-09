// EZD-1420 (S22 Field tasks Layout "Left panel: rooms, each with its phases from the template (demo → rough-in →
// inspection → drywall → finish)"; Data shown "field_task (room, phase, text_en, text_es, status, photos, done_by,
// linked objects), template per room type, last field_pack_issue (date, by, version)"; Validation "tasks tied to
// deleted objects are flagged for review"; board S22FieldTasks): the office's task list as the Tasks tab shows it.
// Browser and server; no React.
import { templateForRoom, type RoomType, type TaskTemplate } from './templates';

export type OfficeTaskStatus = 'draft' | 'published' | 'done';

export type OfficeTask = {
  id: string;
  roomId: string | null;
  room: string;
  phase: string;
  phasePosition: number;
  position: number;
  textEn: string;
  status: OfficeTaskStatus;
  linkedObjects: string[];
  photos: number;
  /** Done on a phone: who (their name, when known) and when. */
  done: { by: string | null; at: string } | null;
  /** Written by the AI draft job (board S22: the sparkle on AI drafts). */
  fromAi: boolean;
};

export type LastIssue = { issuedAt: string; by: string | null; versionNo: number | null };

/** GET /api/projects/[id]/field-tasks. Without Edit field tasks, `tasks` holds no drafts (S22 Decisions 2). */
export type FieldTasksList = {
  canEdit: boolean;
  tasks: OfficeTask[];
  templates: TaskTemplate[];
  lastIssue: LastIssue | null;
  /** EZD-1421 (S22 Issue field pack "Needs at least one published task or a sent version"): a version was sent. */
  hasSentVersion: boolean;
  /** EZD-1502 (assumptions EZD-1502 Settled "Issue field pack while Spanish is not ready"): published and done tasks
   * with no Spanish yet while an assigned member reads Spanish; 0 otherwise, and absent without Edit field tasks. */
  spanishPending?: number;
};

/** A room of the model, as the Tasks tab lists it. */
export type TaskRoom = { id: string; name: string; roomType: RoomType | null };

export type PhaseGroup = { name: string; position: number; tasks: OfficeTask[] };

export type RoomGroup = {
  /** Unique in the list: the room id, else `name:<room name>` for a task whose room is not in the model. */
  key: string;
  roomId: string | null;
  name: string;
  phases: PhaseGroup[];
  count: number;
};

const byTaskOrder = (a: OfficeTask, b: OfficeTask) =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const phaseKey = (name: string) => name.trim().toLowerCase();

function phasesFor(templatePhases: readonly string[], tasks: readonly OfficeTask[]): PhaseGroup[] {
  const phases: PhaseGroup[] = templatePhases.map((name, position) => ({
    name,
    position,
    tasks: [],
  }));
  const extra: PhaseGroup[] = [];
  for (const t of tasks) {
    const k = phaseKey(t.phase);
    let group =
      phases.find((p) => phaseKey(p.name) === k) ?? extra.find((p) => phaseKey(p.name) === k);
    if (group === undefined) {
      group = { name: t.phase, position: t.phasePosition, tasks: [] };
      extra.push(group);
    }
    group.tasks.push(t);
  }
  extra.sort((a, b) => a.position - b.position);
  const all = [...phases, ...extra];
  for (const p of all) p.tasks.sort(byTaskOrder);
  return all;
}

/**
 * The model's rooms in model order, each with its template's phases and its tasks in each phase (task order), then
 * the rooms tasks name that the model no longer has. A task whose phase is not in its room's template keeps a
 * phase of its own after the template's.
 */
export function groupTasks(
  rooms: readonly TaskRoom[],
  templates: readonly TaskTemplate[],
  tasks: readonly OfficeTask[],
): RoomGroup[] {
  const known = new Set(rooms.map((r) => r.id));
  const out: RoomGroup[] = rooms.map((room) => {
    const mine = tasks.filter((t) => t.roomId === room.id);
    const template = templateForRoom(templates, room.roomType);
    return {
      key: room.id,
      roomId: room.id,
      name: room.name,
      phases: phasesFor(
        template.phases.map((p) => p.name),
        mine,
      ),
      count: mine.length,
    };
  });
  const orphans = new Map<string, OfficeTask[]>();
  for (const t of tasks) {
    if (t.roomId !== null && known.has(t.roomId)) continue;
    const key = t.roomId ?? `name:${t.room}`;
    orphans.set(key, [...(orphans.get(key) ?? []), t]);
  }
  for (const [key, list] of orphans) {
    out.push({
      key,
      roomId: list[0]!.roomId,
      name: list[0]!.room,
      phases: phasesFor([], list),
      count: list.length,
    });
  }
  return out;
}

/** The left panel footer counts (board S22: Published, Drafts, Done on site). */
export function taskCounts(tasks: readonly OfficeTask[]): {
  published: number;
  drafts: number;
  done: number;
} {
  let published = 0;
  let drafts = 0;
  let done = 0;
  for (const t of tasks) {
    if (t.status === 'draft') drafts++;
    else if (t.status === 'published') published++;
    else done++;
  }
  return { published, drafts, done };
}

/** S22 Validation: the task names a linked object the model no longer has. */
export function hasMissingLink(task: OfficeTask, has: (id: string) => boolean): boolean {
  return task.linkedObjects.some((id) => !has(id));
}

type StoredLike = { type: string; data: Record<string, unknown> };

const asRecord = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * The template room type of a room's type, as the AI draft job reads it (field-task-draft-run.ts readRooms): kitchen,
 * bath and laundry keep theirs; every other type, and none, uses the Other template.
 */
export function templateRoomType(v: unknown): RoomType | null {
  return v === 'kitchen' || v === 'bath' || v === 'laundry' || v === 'other' ? v : null;
}

/** The model's rooms (every floor) in model order; a room with no name has '' (the panel shows a stand-in). */
export function roomsOf(objects: Iterable<readonly [string, StoredLike]>): TaskRoom[] {
  const out: TaskRoom[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'room') continue;
    const attrs = asRecord(v.data.attributes);
    const name = typeof attrs.name === 'string' ? attrs.name.trim() : '';
    const type = attrs.roomType;
    out.push({
      id,
      name,
      roomType: templateRoomType(type),
    });
  }
  return out;
}

/** EZD-1421 (S22 Issue field pack rules): Issue needs at least one published task or a sent version. */
export function canIssue(list: FieldTasksList): boolean {
  return list.hasSentVersion || list.tasks.some((t) => t.status === 'published');
}
