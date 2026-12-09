// EZD-737 (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; Q-0190 "written scope plus before/after
// drawings or renders, from any revision or design option"; vault/build/assumptions/EZD-737.md Settled "Which renders
// can be picked": "Approved or client-ready renders; either Before or After can be 'Drawing' (EZD-735) or a render; the
// 1600 px preview prints with the label, no cost"; Settled "Design option pick": "the After drawing applies that
// option's patches (EZD-1009 apply), and the render list narrows to that option's renders"). The renders and design
// options a Scope PDF can use.
//
// Read with the client given: the Export route reads under the member's session (RLS keeps it to the caller's company
// and project scope); the export job reads with the secret key and passes the tenant. No cost field is read.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CURRENT_SCHEMA_VERSION,
  applyDesignOption,
  parseStoredObject,
  type DesignOptionData,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import type { Database } from '../../db/database.types';

type Db = SupabaseClient<Database>;

/** The statuses a Scope PDF may print: approved (step 1) or client-ready (step 2) (EZD-1114). */
export const SCOPE_RENDER_STATUSES = ['approved', 'client_ready'] as const;

/** The label printed with a render (EZD-1111 Settled "Label on the image": the board overlay's words). */
export const SCOPE_RENDER_LABEL = 'AI rendering · For illustration; drawings govern';

export type ScopeRender = {
  id: string;
  code: string | null;
  name: string | null;
  renderNo: number;
  designOptionId: string | null;
  previewPath: string;
};

export type ScopeOption = { id: string; label: string; name: string; groupName: string };

const idKey = (id: string) => id.toLowerCase();

// A render code as the Render view shows it (K01 stored, K-01 shown; render-view.ts formatCode, which is editor code
// this server module may not import, EZD-020).
const showCode = (code: string | null): string | null =>
  code === null ? null : /^[A-Z][0-9]{2}$/.test(code) ? `${code[0]}-${code.slice(1)}` : code;

/** "K-01 · Kitchen view"; the code or the name alone when the other is missing; "Render {n}" with neither. */
export function scopeRenderCaption(r: Pick<ScopeRender, 'code' | 'name' | 'renderNo'>): string {
  const parts = [showCode(r.code), r.name?.trim() || null].filter((p): p is string => p !== null && p !== '');
  return parts.length > 0 ? parts.join(' · ') : `Render ${r.renderNo}`;
}

/** "Kitchen layout · A · Island" (the option's group, letter and name). */
export function scopeOptionCaption(o: Pick<ScopeOption, 'label' | 'name' | 'groupName'>): string {
  return `${o.groupName} · ${o.label} · ${o.name}`;
}

/** The renders that go with a design option (null: the base model, renders made with no option). */
export function rendersForOption<T extends Pick<ScopeRender, 'designOptionId'>>(
  renders: readonly T[],
  optionId: string | null,
): T[] {
  return renders.filter((r) =>
    optionId === null ? r.designOptionId === null : r.designOptionId !== null && idKey(r.designOptionId) === idKey(optionId),
  );
}

/** The project's approved and client-ready renders that have a preview, newest first; `ids` narrows to those. */
export async function readScopeRenders(
  db: Db,
  projectId: string,
  opts: { tenantId?: string; ids?: readonly string[] } = {},
): Promise<ScopeRender[]> {
  let q = db
    .from('render')
    .select('id, code, name, render_no, design_option_id, preview_path')
    .eq('project_id', projectId)
    .in('status', [...SCOPE_RENDER_STATUSES]);
  if (opts.tenantId !== undefined) q = q.eq('tenant_id', opts.tenantId);
  if (opts.ids !== undefined) q = q.in('id', opts.ids.map(idKey));
  const { data, error } = await q.order('render_no', { ascending: false });
  if (error) throw error;
  return (data ?? []).flatMap((r) =>
    r.preview_path === null
      ? []
      : [
          {
            id: r.id,
            code: r.code,
            name: r.name,
            renderNo: r.render_no,
            designOptionId: r.design_option_id,
            previewPath: r.preview_path,
          },
        ],
  );
}

type OptionRow = { object_id: string; data: unknown; schema_version: number; type: string };

function parseOption(row: OptionRow): (ScopeOption & { data: DesignOptionData }) | null {
  const r = parseStoredObject({ id: row.object_id, type: row.type, schema_version: row.schema_version, data: row.data });
  if (!r.ok || r.object.type !== 'design_option') return null;
  const d = r.object.data;
  return { id: row.object_id, label: d.label, name: d.name, groupName: d.groupName, data: d };
}

/** The project's live design options (the working model's), by group name, then letter. */
export async function readScopeOptions(db: Db, projectId: string, tenantId?: string): Promise<ScopeOption[]> {
  return (await readOptionRows(db, projectId, tenantId)).map(({ data: _data, ...o }) => o);
}

async function readOptionRows(db: Db, projectId: string, tenantId?: string, id?: string) {
  let q = db
    .from('model_object')
    .select('object_id, type, schema_version, data')
    .eq('project_id', projectId)
    .eq('type', 'design_option')
    .eq('deleted', false);
  if (tenantId !== undefined) q = q.eq('tenant_id', tenantId);
  if (id !== undefined) q = q.eq('object_id', idKey(id));
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as OptionRow[])
    .flatMap((row) => {
      const o = parseOption(row);
      return o === null ? [] : [o];
    })
    .sort(
      (a, b) =>
        a.groupName.localeCompare(b.groupName) || a.label.localeCompare(b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/** One live design option of the project with its patches; null when there is none. */
export async function readScopeOption(
  db: Db,
  projectId: string,
  optionId: string,
  tenantId?: string,
): Promise<(ScopeOption & { data: DesignOptionData }) | null> {
  return (await readOptionRows(db, projectId, tenantId, optionId))[0] ?? null;
}

/**
 * The objects with an option's patches applied (EZD-1009 applyDesignOption). An object that does not parse is kept
 * as stored; a patch that does not apply is skipped, as the option card skips it.
 */
export function withOption(objects: readonly StoredObject[], option: Pick<DesignOptionData, 'modelDelta'>): StoredObject[] {
  const parsed: ModelObject[] = [];
  const unparsed: StoredObject[] = [];
  for (const o of objects) {
    const r = parseStoredObject(o);
    if (r.ok) parsed.push(r.object);
    else unparsed.push(o);
  }
  const applied = applyDesignOption(parsed, option).objects.map(
    (o): StoredObject => ({ id: o.id, type: o.type, schema_version: CURRENT_SCHEMA_VERSION, data: o.data }),
  );
  return [...applied, ...unparsed];
}
