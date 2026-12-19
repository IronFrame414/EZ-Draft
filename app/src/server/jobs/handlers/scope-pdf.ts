// EZD-735 (AC-EZD-735-1 "Downloading a Scope PDF for a revision gives one PDF with the scope text and both drawings";
// Q-0190; vault/build/assumptions/EZD-735.md Settled): the Scope PDF run of the export job (kind `export`, payload
// `{ scope: { versionId } }`; handlers/pdf-export.ts hands it here), so its file downloads as the permit set's do.
//
// With the secret key, every query filtered by the job's tenant and project:
// 1. The project's name, address and scope of work; its sent versions and issued revisions (scope-versions.ts).
// 2. The picked version: the working copy (versionId null; the live objects) or one of those (its frozen objects; a
//    checkpoint that is neither is refused).
// 3. Before: the proposed plan of the version sent or issued just before the picked one, else the picked version's
//    existing plan (A1.0's view). After: the picked version's proposed plan (A3.0's view). Both on the lowest floor.
// 4. The diff by object id of what each drawing shows (lib/versions/version-diff, Q-0700): what Before shows and After
//    does not is drawn into After red and dashed, what is new or changed in After is drawn in amber.
// 5. One file, "{address} Scope {version}.pdf", at <tenant>/<project>/<job>/scope.pdf in the exports bucket.
// Safe to run twice: the path is fixed by the job id, written with upsert, and the date printed is the job's.
// EZD-737 (AC-EZD-737-1; Q-0190 "drawings or renders, from any revision or design option"; vault/build/assumptions/
// EZD-737.md Settled "Which renders can be picked", "Design option pick"): the payload may also name
// - designOptionId: a live design option of the project; After applies its patches (EZD-1009 applyDesignOption) over
//   the picked version before the diff, and its caption names the option;
// - before / after: an approved or client-ready render of the project (made with that option, or with none when no
//   option is picked), printed in place of that drawing from its 1600 px preview with its caption and label.
// Each render is read again here with the secret key, by tenant, project and status, so a render of another company,
// project or status prints nothing (render_not_found), and its preview must sit in its own folder.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parseStoredObject,
  type DrawingItem,
  type DrawingList,
  type SheetView,
  type StoredObject,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { versionDiff } from '../../../lib/versions/version-diff';
import { viewShows } from '../../../lib/sheets/viewport';
import { viewportDrawingList } from '../../../workers/sheet-job';
import type { Database } from '../../db/database.types';
import { JobError } from '../errors';
import { EXISTING_CAPTION, writeScopePdf } from '../pdf-export/scope-pdf';
import {
  WORKING_COPY_LABEL,
  readScopeVersions,
  scopeVersionLabel,
  type ScopeVersion,
} from '../pdf-export/scope-versions';
import type { ItemTint } from '../pdf-export/write-pdf';
import {
  SCOPE_RENDER_LABEL,
  readScopeOption,
  readScopeRenders,
  rendersForOption,
  scopeRenderCaption,
  withOption,
  type ScopeRender,
} from '../pdf-export/scope-renders';
import { RENDERS_BUCKET } from '../../renders/paths';

type Db = SupabaseClient<Database>;

export type ScopePdfPayload = {
  versionId: string | null;
  // EZD-737: the design option After shows (null or absent: the base model).
  designOptionId?: string | null;
  // EZD-737: a render printed in place of the Before or After drawing (null or absent: the drawing).
  before?: string | null;
  after?: string | null;
};

// The After drawing's marks (vault/build/assumptions/EZD-735.md Open): Q-0703's red for removed, amber for changed.
export const REMOVED_TINT: ItemTint = { color: '#c62828', dashed: true };
export const CHANGED_TINT: ItemTint = { color: '#b26a00', dashed: false };

export const SCOPE_FILE_KEY = 'scope';

// EZD-2163 (wording review 2026-12-17, row ea9895dc): the header date reads "Nov 26, 2026", as other dates do, on the
// company's calendar day (America/New_York, as the rules print page and the code editions use).
/** "Nov 26, 2026" for the job's time. */
export function scopeDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  }).format(new Date(iso));
}

// "336 Golfview Rd Scope Rev 1.pdf" (assumptions EZD-735 Settled wording). A slash or backslash in the address would
// read as a folder when saved, so it becomes a dash.
export function scopeFileName(address: string, version: string): string {
  return `${address.trim().replace(/[\\/]/g, '-')} Scope ${version}.pdf`;
}

const idKey = (id: string) => id.toLowerCase();

// The lowest floor of a version (by order, then id), as the sheets read floors.
function lowestFloor(objects: readonly StoredObject[]): string | null {
  const floors: { id: string; order: number }[] = [];
  for (const o of objects) {
    if (o.type !== 'floor') continue;
    const r = parseStoredObject(o);
    if (r.ok && r.object.type === 'floor') floors.push({ id: r.object.id, order: r.object.data.order });
  }
  floors.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return floors[0]?.id ?? null;
}

// What a view shows, as the diff compares it: each stored object the view takes, by id.
function shownValues(objects: readonly StoredObject[], view: SheetView): Map<string, ObjectValue> {
  const out = new Map<string, ObjectValue>();
  for (const o of objects) {
    const data = (o.data ?? {}) as Record<string, unknown>;
    if (!viewShows(view, data.status)) continue;
    out.set(o.id, { type: o.type, schemaVersion: o.schema_version, data });
  }
  return out;
}

export type ScopeDrawings = {
  before: DrawingList;
  after: DrawingList;
  tintOf: (item: DrawingItem) => ItemTint | null;
};

// Before and After of one floor, and the After drawing's marks.
export function scopeDrawings(
  beforeObjects: readonly StoredObject[],
  beforeView: SheetView,
  afterObjects: readonly StoredObject[],
): ScopeDrawings {
  const afterLevel = lowestFloor(afterObjects);
  const beforeFloors = new Set(beforeObjects.filter((o) => o.type === 'floor').map((o) => idKey(o.id)));
  const beforeLevel =
    afterLevel !== null && beforeFloors.has(idKey(afterLevel)) ? afterLevel : lowestFloor(beforeObjects);
  const empty = (level: string): DrawingList => ({ level, items: [], omitted: [] });
  const before =
    beforeLevel === null ? empty('') : viewportDrawingList(beforeObjects, beforeLevel, beforeView);
  const afterOwn = afterLevel === null ? empty('') : viewportDrawingList(afterObjects, afterLevel, 'proposed');
  const diff = versionDiff(shownValues(beforeObjects, beforeView), shownValues(afterObjects, 'proposed'));
  const removed = new Set(diff.removed.map(idKey));
  const marked = new Set([...diff.changed, ...diff.added].map(idKey));
  const after: DrawingList = {
    level: afterOwn.level,
    items: [...afterOwn.items, ...before.items.filter((i) => removed.has(idKey(i.objectId)))],
    omitted: afterOwn.omitted,
  };
  const tintOf = (item: DrawingItem): ItemTint | null => {
    const k = idKey(item.objectId);
    return removed.has(k) ? REMOVED_TINT : marked.has(k) ? CHANGED_TINT : null;
  };
  return { before, after, tintOf };
}

export type ScopePdfDeps = {
  readObjects: (db: Db, tenantId: string, projectId: string) => Promise<StoredObject[]>;
  readVersionObjects: (db: Db, tenantId: string, projectId: string, versionId: string) => Promise<StoredObject[]>;
};

export async function writeScopeFile(
  db: Db,
  input: {
    tenantId: string;
    projectId: string;
    dir: string;
    createdAt: string;
    versionId: string | null;
    designOptionId?: string | null;
    before?: string | null;
    after?: string | null;
  },
  deps: ScopePdfDeps,
): Promise<{ name: string; key: string; sheets: string[]; bucket: 'exports'; path: string }> {
  const { tenantId, projectId } = input;
  const [project, versions] = await Promise.all([
    db
      .from('project')
      .select('name, address, scope_of_work')
      .eq('tenant_id', tenantId)
      .eq('id', projectId)
      .maybeSingle(),
    readScopeVersions(db, projectId, tenantId),
  ]);
  if (project.error) throw project.error;
  if (project.data === null) throw new JobError('project_not_found', { retry: false });

  let picked: ScopeVersion | null = null;
  let prior: ScopeVersion | null;
  if (input.versionId === null) prior = versions.at(-1) ?? null;
  else {
    const at = versions.findIndex((v) => idKey(v.id) === idKey(input.versionId!));
    if (at < 0) throw new JobError('version_not_found', { retry: false });
    picked = versions[at]!;
    prior = at > 0 ? versions[at - 1]! : null;
  }
  const optionId = input.designOptionId ?? null;
  const renderIds = [input.before ?? null, input.after ?? null].filter((r): r is string => r !== null);
  const [option, renders] = await Promise.all([
    optionId === null ? Promise.resolve(null) : readScopeOption(db, projectId, optionId, tenantId),
    renderIds.length === 0
      ? Promise.resolve([] as ScopeRender[])
      : readScopeRenders(db, projectId, { tenantId, ids: renderIds }),
  ]);
  if (optionId !== null && option === null) throw new JobError('design_option_not_found', { retry: false });
  const usable = rendersForOption(renders, optionId);
  const renderOf = (id: string | null | undefined): ScopeRender | null => {
    if (id === null || id === undefined) return null;
    const r = usable.find((x) => idKey(x.id) === idKey(id));
    if (r === undefined) throw new JobError('render_not_found', { retry: false });
    return r;
  };
  const beforeRender = renderOf(input.before);
  const afterRender = renderOf(input.after);

  const [pickedObjects, priorObjects, beforeImage, afterImage] = await Promise.all([
    picked === null
      ? deps.readObjects(db, tenantId, projectId)
      : deps.readVersionObjects(db, tenantId, projectId, picked.id),
    prior === null ? Promise.resolve(null) : deps.readVersionObjects(db, tenantId, projectId, prior.id),
    beforeRender === null ? Promise.resolve(null) : readPreview(db, tenantId, projectId, beforeRender),
    afterRender === null ? Promise.resolve(null) : readPreview(db, tenantId, projectId, afterRender),
  ]);
  const objects = option === null ? pickedObjects : withOption(pickedObjects, option.data);
  const drawings =
    priorObjects === null
      ? scopeDrawings(pickedObjects, 'existing', objects)
      : scopeDrawings(priorObjects, 'proposed', objects);

  const label = picked === null ? WORKING_COPY_LABEL : scopeVersionLabel(picked);
  const afterCaption = option === null ? label : `${label} · ${option.label} · ${option.name}`;
  const beforeCaption = prior === null ? EXISTING_CAPTION : scopeVersionLabel(prior);
  const name = scopeFileName(project.data.address, label);
  const paragraphs = [project.data.scope_of_work, picked?.description ?? null]
    .map((p) => p?.trim() ?? '')
    .filter((p) => p !== '');
  const bytes = await writeScopePdf({
    title: name.replace(/\.pdf$/, ''),
    projectName: project.data.name,
    address: project.data.address,
    versionLine: `${label} · ${scopeDate(input.createdAt)}`,
    paragraphs,
    before:
      beforeRender === null || beforeImage === null
        ? { list: drawings.before, caption: beforeCaption }
        : { image: beforeImage, caption: scopeRenderCaption(beforeRender), label: SCOPE_RENDER_LABEL },
    after:
      afterRender === null || afterImage === null
        ? { list: drawings.after, caption: afterCaption, tintOf: drawings.tintOf }
        : { image: afterImage, caption: scopeRenderCaption(afterRender), label: SCOPE_RENDER_LABEL },
  });
  const path = `${input.dir}/${SCOPE_FILE_KEY}.pdf`;
  const { error } = await db.storage
    .from('exports')
    .upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new JobError('storage_unavailable', { retry: true });
  return { name, key: SCOPE_FILE_KEY, sheets: [], bucket: 'exports', path };
}

// EZD-737: a render's 1600 px preview, from its own folder of the renders bucket (<tenant>/<project>/<render>/).
async function readPreview(db: Db, tenantId: string, projectId: string, r: ScopeRender): Promise<Uint8Array> {
  const path = r.previewPath;
  if (!path.toLowerCase().startsWith(`${tenantId}/${projectId}/${r.id}/`.toLowerCase()) || path.includes('..'))
    throw new JobError('render_not_found', { retry: false });
  const { data, error } = await db.storage.from(RENDERS_BUCKET).download(path);
  if (error || data === null) throw new JobError('storage_unavailable', { retry: true });
  return new Uint8Array(await data.arrayBuffer());
}
