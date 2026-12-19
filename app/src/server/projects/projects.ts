// EZD-117a Step 5 (vault/plans/EZD-117a.md Decided "Query params", "Cursor", "listProjects", "countProjects";
// S01 Controls, Data shown): server-only helpers for the Projects page. Reads go through the caller's session
// client (RLS: the claim tenant and the viewer's scope), one rpc each, never `.from()`.
// EZD-117b Build step 4 (vault/plans/EZD-117b.md Decided "parseProjectSearch", "RPC args"): the `q` search;
// an empty search is never sent as `p_search`.
// EZD-118 Build step 4 (vault/plans/EZD-118.md Decided "`parseNewProject`", "`createProject`"; Q-0396): the New
// project body and the one write, `public.create_project` (M1), through the caller's session client.
// EZD-221a Build step 6 (vault/plans/EZD-221a.md Decided "parseNewProject", "createProject"; Q-0566): a template goes through create_project_with_objects.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { reportError } from '../errors/report';
import {
  PROJECT_SEARCH_MAX,
  PROJECT_SORTS,
  PROJECT_STATES,
  PROJECT_TABS,
  LOCK_HOLDER_IDS_MAX,
  type ProjectCounts,
  type ProjectLockHolder,
  type ProjectPage,
  type ProjectSort,
  type ProjectTab,
} from '../../lib/projects/projects';
import {
  PROJECT_ADDRESS_MAX,
  PROJECT_NAME_MAX,
  PROJECT_TYPES,
  SCOPE_OF_WORK_MAX,
  SCOPE_TRADES,
  normalizeScopeTrades,
  type ScopeTrade,
  type ProjectType,
} from '../../lib/projects/new-project';
import { isPermitDate } from '../../lib/code-edition/editions';
import { TEMPLATE_KEYS, isTemplateSize, type TemplateBody } from '../../lib/projects/templates';
import type { Database, Json } from '../db/database.types';
import { badProjectCodeField } from '@ezdraft/geometry/code-check';
import type { CodeFieldValues } from '../../lib/projects/code-fields';
import { buildTemplateObjects } from './template-objects';
import { requestIp } from '../events/event-log';
import { initialsFor } from '../../lib/users/initials';

export type ProjectCursor = {
  id: string;
  u: string;
  n: string;
  m: boolean;
  c: string;
  r: number;
  o: number;
};

export type ProjectListQuery = { tab: ProjectTab; sort: ProjectSort; after: ProjectCursor | null };

// Every cursor this schema accepts is accepted by PostgreSQL's casts in M1 (plan Decided "Cursor"):
// `u` at most 32 characters, no year 0000, offsets within +-15:59, text well-formed without U+0000,
// `o` within integer.
const pgKey = z
  .string()
  .max(1000)
  .refine((v) => v.isWellFormed() && !v.includes('\u0000'));
const pgTimestamp = (v: string): boolean =>
  !v.startsWith('0000') && !/[+-](1[6-9]|2\d):\d\d$/.test(v);

const cursorSchema = z.strictObject({
  id: z.uuid(),
  u: z.iso.datetime({ offset: true }).max(32).refine(pgTimestamp),
  n: pgKey,
  m: z.boolean(),
  c: pgKey,
  // EZD-137: complete is status rank 6 (Complete sorts last, Q-0700).
  r: z.number().int().min(1).max(6),
  o: z.number().int().min(0).max(2147483647),
});

const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;

export function encodeCursor(c: ProjectCursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

export function decodeCursor(s: string): ProjectCursor | null {
  if (s.length > 8200 || !CURSOR_PATTERN.test(s)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = cursorSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// EZD-124: `archived` is a tab, not a status; list_projects reads it as archived projects only.
const isTab = (v: string): v is ProjectTab => (PROJECT_TABS as readonly string[]).includes(v);
const isSort = (v: string): v is ProjectSort => (PROJECT_SORTS as readonly string[]).includes(v);

export function parseProjectListQuery(params: URLSearchParams): ProjectListQuery | null {
  const status = params.get('status');
  const sort = params.get('sort');
  const afterRaw = params.get('after');
  let tab: ProjectTab = 'all';
  if (status !== null) {
    if (!isTab(status)) return null;
    tab = status;
  }
  let order: ProjectSort = 'edited';
  if (sort !== null) {
    if (!isSort(sort)) return null;
    order = sort;
  }
  let after: ProjectCursor | null = null;
  if (afterRaw !== null) {
    after = decodeCursor(afterRaw);
    if (after === null) return null;
  }
  return { tab, sort: order, after };
}

export function parseProjectSearch(params: URLSearchParams): string | null {
  const search = (params.get('q') ?? '').trim();
  return search.length > PROJECT_SEARCH_MAX ? null : search;
}

const holderRowSchema = z.object({ name: z.string().nullable(), email: z.string() });

// EZD-2148: the name (trimmed; blank is null) and initials of a lock holder. The email never leaves the server.
export function toLockHolder(row: { name: string | null; email: string }): ProjectLockHolder {
  const name = row.name?.trim() ? row.name.trim() : null;
  return { name, initials: initialsFor(name, row.email) };
}

const pageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      clientName: z.string().nullable(),
      address: z.string(),
      status: z.enum(PROJECT_STATES),
      openItems: z.number().int().nonnegative(),
      hasThumbnail: z.boolean(),
      versionNo: z.number().int().positive().nullable(),
      // EZD-2181 (audit N9): the client Rev of the newest send, …_client_rev_labels.sql; absent before Rev 0.
      revNo: z.number().int().nonnegative().optional(),
      archived: z.boolean(),
      // EZD-314: list_projects (…_add_project_importing.sql) reads an import in progress.
      importing: z.boolean().optional(),
      // EZD-1422 (Q-0204): the waiting field measure request, …_field_measure_request.sql.
      fieldMeasureWait: z.object({ sentTo: z.string(), mine: z.boolean() }).nullable().optional(),
      // EZD-2148: another member's edit lock, …_project_card_lock_holder.sql (the email is for the initials only).
      lockHolder: holderRowSchema.optional(),
    }),
  ),
  next: cursorSchema.nullable(),
});

const countsSchema = z.strictObject({
  all: z.number().int().nonnegative(),
  draft: z.number().int().nonnegative(),
  client_review: z.number().int().nonnegative(),
  permit_submitted: z.number().int().nonnegative(),
  approved: z.number().int().nonnegative(),
  in_build: z.number().int().nonnegative(),
  complete: z.number().int().nonnegative(),
  archived: z.number().int().nonnegative(),
});

export async function listProjects(
  client: SupabaseClient<Database>,
  q: ProjectListQuery,
  search?: string,
): Promise<ProjectPage> {
  const { data, error } = await client.rpc('list_projects', {
    p_sort: q.sort,
    ...(q.tab === 'all' ? {} : { p_status: q.tab }),
    ...(q.after === null ? {} : { p_after: q.after }),
    ...(search ? { p_search: search } : {}),
  });
  if (error) throw error;
  const parsed = pageSchema.safeParse(data);
  if (!parsed.success) throw new Error('list_projects_bad_result');
  const { next } = parsed.data;
  const items = parsed.data.items.map(({ lockHolder, ...item }) =>
    lockHolder === undefined ? item : { ...item, lockHolder: toLockHolder(lockHolder) },
  );
  return { items, next: next === null ? null : encodeCursor(next) };
}

const lockHoldersSchema = z.array(z.object({ projectId: z.string(), lockHolder: holderRowSchema }));

// EZD-2148: `?ids=` of the lock holders read (comma separated uuids, 1 to LOCK_HOLDER_IDS_MAX, duplicates
// dropped); null when missing or malformed.
export function parseLockHolderIds(params: URLSearchParams): string[] | null {
  const raw = params.get('ids');
  if (raw === null || raw === '') return null;
  const ids = raw.split(',');
  if (ids.length > LOCK_HOLDER_IDS_MAX) return null;
  if (!ids.every((id) => z.uuid().safeParse(id).success)) return null;
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}

// EZD-2148: the lock holders of the given projects in the viewer's scope, other members only, by project id.
export async function listLockHolders(
  client: SupabaseClient<Database>,
  ids: readonly string[],
): Promise<Record<string, ProjectLockHolder>> {
  const { data, error } = await client.rpc('list_project_lock_holders', {
    p_project_ids: [...ids],
  });
  if (error) throw error;
  const parsed = lockHoldersSchema.safeParse(data);
  if (!parsed.success) throw new Error('list_project_lock_holders_bad_result');
  const out: Record<string, ProjectLockHolder> = {};
  for (const r of parsed.data) out[r.projectId] = toLockHolder(r.lockHolder);
  return out;
}

export async function countProjects(
  client: SupabaseClient<Database>,
  search?: string,
): Promise<ProjectCounts> {
  const { data, error } = search
    ? await client.rpc('count_projects', { p_search: search })
    : await client.rpc('count_projects');
  if (error) throw error;
  const parsed = countsSchema.safeParse(data);
  if (!parsed.success) throw new Error('count_projects_bad_result');
  return parsed.data;
}

export type NewProjectValues = {
  name: string;
  address: string;
  type: ProjectType;
  customerId: string | null;
  scopeOfWork: string | null;
  // EZD-739 (Q-0764; Q-0779): the ticked scope boxes in the fixed order; absent when none is ticked.
  scopeTrades?: ScopeTrade[];
  // EZD-643 (Q-0765): the permit application date, 'YYYY-MM-DD'; absent when none is given.
  permitApplicationDate?: string;
  template: TemplateBody | null;
  // EZD-620: the project code fields set in the wizard; absent when none is set.
  codeFields?: CodeFieldValues;
  // EZD-129 (Q-0202; AC-EZD-129-3): the wizard's Foreman, a membership id; absent when none is picked.
  foremanId?: string;
  // EZD-301 (S01 Events emitted): `file` when the project starts from a file; absent for Standalone.
  // EZD-1422 (S01 Input source): `field_measure` sends the Foreman (foremanId, then required) the S17b link.
  source?: 'file' | 'field_measure';
};

const size = z.number().refine(isTemplateSize);

const newProjectSchema = z.strictObject({
  name: z.string().max(PROJECT_NAME_MAX),
  address: z.string().max(PROJECT_ADDRESS_MAX),
  type: z.enum(PROJECT_TYPES),
  customerId: z.uuid().nullable(),
  scopeOfWork: z.string().max(SCOPE_OF_WORK_MAX),
  scopeTrades: z.array(z.enum(SCOPE_TRADES)).max(SCOPE_TRADES.length).optional(),
  permitApplicationDate: z.string().refine(isPermitDate).optional(),
  template: z
    .strictObject({ key: z.enum(TEMPLATE_KEYS), width: size, length: size, ceilingHeight: size })
    .nullable()
    .optional(),
  foremanId: z.uuid().nullable().optional(),
  source: z.enum(['standalone', 'file', 'field_measure']).optional(),
  // EZD-620: checked by badProjectCodeField below.
  codeFields: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).optional(),
});

export function parseNewProject(body: unknown): NewProjectValues | null {
  const parsed = newProjectSchema.safeParse(body);
  if (!parsed.success) return null;
  const name = parsed.data.name.trim();
  const address = parsed.data.address.trim();
  const scope = parsed.data.scopeOfWork.trim();
  if (name === '' || address === '') return null;
  const trades = parsed.data.scopeTrades ?? [];
  if (new Set(trades).size !== trades.length) return null;
  // EZD-1422: Field measure needs the Foreman who gets the link, and starts with no template.
  if (parsed.data.source === 'field_measure' && (!parsed.data.foremanId || parsed.data.template)) {
    return null;
  }
  const codeFields = parsed.data.codeFields ?? {};
  if (badProjectCodeField(codeFields) !== null) return null;
  return {
    name,
    address,
    type: parsed.data.type,
    customerId: parsed.data.customerId,
    scopeOfWork: scope === '' ? null : scope,
    ...(trades.length > 0 ? { scopeTrades: normalizeScopeTrades(trades) } : {}),
    ...(parsed.data.permitApplicationDate !== undefined
      ? { permitApplicationDate: parsed.data.permitApplicationDate }
      : {}),
    template: parsed.data.template ?? null,
    ...(Object.keys(codeFields).length > 0 ? { codeFields } : {}),
    ...(parsed.data.foremanId ? { foremanId: parsed.data.foremanId } : {}),
    ...(parsed.data.source === 'file' ? { source: 'file' as const } : {}),
    ...(parsed.data.source === 'field_measure' ? { source: 'field_measure' as const } : {}),
  };
}

export type CreateProjectResult =
  | { ok: true; projectId: string; tenantId: string }
  | {
      ok: false;
      code: 'permission_denied' | 'invalid_input' | 'customer_unavailable' | 'foreman_unavailable';
    };

type CreateProjectArgs = Database['public']['Functions']['create_project']['Args'];
type CreateProjectWithObjectsArgs =
  Database['public']['Functions']['create_project_with_objects']['Args'];

export async function createProject(
  client: SupabaseClient<Database>,
  v: NewProjectValues,
  // EZD-116 (S15d Decision 4; Q-0697 03): the per-project copy of the company defaults, worked out by the
  // route from the registry; stored as project.settings.defaults.
  defaults?: Record<string, number>,
): Promise<CreateProjectResult> {
  const ip = await requestIp();
  // The generated Args type marks every argument non-null; the function takes a null customer and scope.
  const args = {
    p_name: v.name,
    p_address: v.address,
    p_type: v.type,
    p_customer_id: v.customerId,
    p_scope_of_work: v.scopeOfWork,
    // EZD-129: sent only when a Foreman is picked, so a call without one is unchanged.
    ...(v.foremanId !== undefined ? { p_foreman_membership_id: v.foremanId } : {}),
    ...(defaults !== undefined ? { p_defaults: defaults } : {}),
    // EZD-739: sent only when a box is ticked; the column's default is none ticked.
    ...(v.scopeTrades !== undefined && v.scopeTrades.length > 0
      ? { p_scope_trades: v.scopeTrades }
      : {}),
    // EZD-643: sent only when a date is given; the database picks the edition (Q-0765).
    ...(v.permitApplicationDate !== undefined
      ? { p_permit_application_date: v.permitApplicationDate }
      : {}),
    // EZD-1706: the user.scope_changed row (a Foreman picked) carries the request IP; sent only inside a request.
    ...(ip !== null ? { p_ip: ip } : {}),
  };
  const { data, error } =
    v.template === null
      ? await client.rpc('create_project', args as unknown as CreateProjectArgs)
      : await client.rpc('create_project_with_objects', {
          ...args,
          p_objects: buildTemplateObjects(v.template),
        } as unknown as CreateProjectWithObjectsArgs);
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') {
      if (error.message.includes('customer_unavailable')) {
        return { ok: false, code: 'customer_unavailable' };
      }
      return error.message.includes('foreman_unavailable')
        ? { ok: false, code: 'foreman_unavailable' }
        : { ok: false, code: 'invalid_input' };
    }
    throw error;
  }
  const row = data?.[0];
  if (!row) throw new Error('create_project_no_row');
  // EZD-620: the wizard's code fields, written once the project exists (update_project_code_fields takes Edit model;
  // the wizard shows them only with Create projects and Edit model). The project is made either way; a save that
  // fails is reported, and the values can be set again in Project settings.
  if (v.codeFields !== undefined && Object.keys(v.codeFields).length > 0) {
    const saved = await client.rpc('update_project_code_fields', {
      p_project: row.project_id,
      p_changes: v.codeFields as Json,
    });
    if (saved.error) {
      await reportError(new Error(`project_code_fields_${saved.error.code}`), {
        source: 'function',
        location: 'createProject.code_fields',
        alert: false,
      });
    }
  }
  return { ok: true, projectId: row.project_id, tenantId: row.tenant_id };
}
