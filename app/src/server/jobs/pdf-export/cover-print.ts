// EZD-2110 (AC-EZD-2110-1 to -4; 09h Sheet set rules "A0.0 Cover + index + key", "Key: ... each set shows only the
// symbols and abbreviations used, updated as objects are added or removed ... every sheet or the cover only"; S13
// Decision 8; Q-0787): what a print's pages carry beyond their drawings, shared by the PDF export
// (handlers/pdf-export.ts) and the client sheet images (handlers/client-sheet-images.ts), so the client's image of a
// page shows the cover and key its PDF page prints (AC-EZD-2110-4).
//
// Each is built by the Sheets preview's own code from the printed objects:
// - A0.0: cover-sheet.ts coverLayout, with the project's title block values (the project block and the scope of work;
//   none when the print has no title block), the set's sheets in set order (the sheet index), the project's general
//   and required notes, and the work-area plan of work-area-plan.ts (EZD-620's numbers; no block without a work area).
// - Every page: sheet-key.ts sheetSymbolKey (the set's placement, On every sheet or On cover only; only the symbols
//   the objects use), drawn at the top of the notes column; on A0.0 the cover's notes start under it.
// EZD-2176: the key's ABBREVIATIONS list reads the company's abbreviations (readAbbreviations) with the system ones,
// and the set's sheet notes and the cover's notes, as the preview does (sheet-key.ts sheetSymbolKey).
// The notes are read as server/libraries/set-notes.ts reads them for the preview (EZD-714), but with the secret key,
// so every query here is filtered by the job's tenant.
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseStoredObject, type ModelObject, type SheetSetData, type StoredObject } from '@ezdraft/geometry';
import type { Objects } from '../../../editor/model/patches';
import { PROJECT_TYPES } from '../../../lib/projects/new-project';
import type { Abbreviation } from '../../../lib/sheets/sheet-abbreviations';
import { sheetNotesColumn, type SetNote, type SetNotes, type Sheet } from '../../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../../lib/title-block/sheet-title-block';
import type { Database } from '../../db/database.types';
import type { CoverStyle } from './cover-pdf';
import type { PdfSheet } from './write-pdf';

type Db = SupabaseClient<Database>;

// As listLibraryItems (server/libraries/libraries.ts): a company library is capped at this many rows.
const NOTES_MAX = 2000;

// A note's group and project types, read as lib/libraries/libraries.ts noteDataOf reads them (group "code" or else
// "general"; the listed project types, every type when none is listed). That module is not imported here: it brings the
// Libraries screen's messages into every page that reaches the export job (EZD-1995 page message lists). Its note types
// are the project types (NOTE_PROJECT_TYPES equals new-project.ts PROJECT_TYPES).
function noteOf(data: unknown): { group: 'general' | 'code'; projectTypes: readonly string[] } {
  const obj = data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const raw = Array.isArray(obj.projectTypes) ? obj.projectTypes : [];
  const types = PROJECT_TYPES.filter((p) => raw.includes(p));
  return { group: obj.group === 'code' ? 'code' : 'general', projectTypes: types.length > 0 ? types : [...PROJECT_TYPES] };
}

// The notes the project's set prints (set-notes.ts getSetNotes): general, the company's general notes for the
// project's type in library order; required, the project's submittal profile's required notes in the profile's order.
// A note that is both is listed once, under required. Null when the project is not the tenant's.
export async function readSetNotes(db: Db, tenantId: string, projectId: string): Promise<SetNotes | null> {
  const project = await db
    .from('project')
    .select('type, submittal_profile_id')
    .eq('tenant_id', tenantId)
    .eq('id', projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;
  const profileId = project.data.submittal_profile_id;
  const [profile, notes] = await Promise.all([
    profileId === null
      ? Promise.resolve({ data: null, error: null })
      : db
          .from('submittal_profile')
          .select('required_notes')
          .eq('tenant_id', tenantId)
          .eq('id', profileId)
          .maybeSingle(),
    db
      .from('library_item')
      .select('id, name, data')
      .eq('tenant_id', tenantId)
      .eq('kind', 'note')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(NOTES_MAX),
  ]);
  if (profile.error) throw profile.error;
  if (notes.error) throw notes.error;
  const list = notes.data.map((n) => ({ id: n.id, text: n.name, note: noteOf(n.data) }));
  const byId = new Map(list.map((n) => [n.id, n]));
  const toSetNote = (n: (typeof list)[number]): SetNote => ({ id: n.id, text: n.text, group: n.note.group });
  const required = (profile.data?.required_notes ?? []).flatMap((id) => {
    const n = byId.get(id);
    return n === undefined ? [] : [toSetNote(n)];
  });
  const requiredIds = new Set(required.map((n) => n.id));
  const type = project.data.type;
  const general = list
    .filter((n) => n.note.group === 'general' && n.note.projectTypes.includes(type) && !requiredIds.has(n.id))
    .map(toSetNote);
  return { general, required };
}

// EZD-2176: the company's abbreviations (library_item kind 'abbreviation': the name, data.meaning), by name, as
// server/libraries/libraries.ts listLibraryItems reads them, filtered by the job's tenant.
export async function readAbbreviations(db: Db, tenantId: string): Promise<Abbreviation[]> {
  const { data, error } = await db
    .from('library_item')
    .select('name, data')
    .eq('tenant_id', tenantId)
    .eq('kind', 'abbreviation')
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .limit(NOTES_MAX);
  if (error) throw error;
  return data.map((r) => {
    const d = r.data;
    const m = d !== null && typeof d === 'object' && !Array.isArray(d) ? d.meaning : undefined;
    return { name: r.name, meaning: typeof m === 'string' ? m : '' };
  });
}

// The printed objects as the editor holds them (sheet-key.ts reads that shape).
function objectsMap(objects: readonly StoredObject[]): Objects {
  return new Map(
    objects.map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: (o.data ?? {}) as Record<string, unknown> },
    ]),
  );
}

export type CoverPrint = {
  data: SheetSetData;
  // The set's sheets in set order.
  sheets: readonly Sheet[];
  objects: readonly StoredObject[];
  // The project's title block values; null when the print has none (the cover then has no project block).
  titleBlock: ProjectTitleBlock | null;
  notes: SetNotes | null;
  // EZD-2176: the company's abbreviations (readAbbreviations); absent, the key reads the system ones only.
  abbreviations?: readonly Abbreviation[];
};

// Each page with its symbol key, when the set puts one on it, and A0.0 with its cover blocks. The preview's modules are
// lazy (11 Performance rule 7), so they are loaded here with import().
export async function withCoverSheet(pages: Map<string, PdfSheet>, print: CoverPrint): Promise<void> {
  const [cover, keys, area] = await Promise.all([
    import('../../../lazy/sheets-screen/cover-sheet'),
    import('../../../lazy/sheets-screen/sheet-key'),
    import('../../../lazy/sheets-screen/work-area-plan'),
  ]);
  const style: CoverStyle = {
    textPt: cover.COVER_TEXT_PT,
    titlePt: cover.COVER_TITLE_PT,
    namePt: cover.COVER_NAME_PT,
    lineIn: cover.COVER_LINE_IN,
    headIn: keys.KEY_HEAD_IN,
    padIn: keys.KEY_PAD_IN,
    rowIn: keys.KEY_ROW_IN,
    swatchW: keys.KEY_SWATCH_W_IN,
    swatchH: keys.KEY_SWATCH_H_IN,
    keyTitlePt: keys.KEY_TITLE_PT,
    keyLabelPt: keys.KEY_LABEL_PT,
    hatchPenIn: cover.WORK_AREA_PEN_IN,
  };
  const objects = objectsMap(print.objects);
  // EZD-2177: with the set's viewports, so each page keys the floors and views its own viewports draw.
  const set = {
    kind: print.data.kind,
    keyPlacement: print.data.keyPlacement,
    viewports: print.data.viewports,
    viewportSheets: print.data.viewportSheets,
  };
  const column = sheetNotesColumn(print.data.size);
  for (const [n, page] of pages) {
    // EZD-3087: the discipline sheets' key lists and counts what the page's own drawings hold (its plan lists, not its
    // tables); a page given no drawing reads the model.
    const plans = (page.viewports ?? []).filter((v) => v.marks !== false);
    const key = keys.sheetSymbolKey(set, n, objects, {
      abbreviations: print.abbreviations ?? [],
      annotations: print.data.annotations ?? [],
      notes: print.notes,
      ...(plans.length === 0 ? {} : { drawn: plans.flatMap((v) => v.list.items.map((i) => i.objectId)) }),
      // EZD-2244: and what the page's catalog-linked items printed, from the plan symbols it was drawn with.
      ...(page.planSymbols === undefined ? {} : { planSymbols: page.planSymbols }),
    });
    let next: PdfSheet =
      key === null
        ? page
        : {
            ...page,
            symbolKey: {
              key,
              x: column.x,
              y: column.y,
              width: column.width,
              title: keys.SYMBOL_KEY_TITLE,
              heading: keys.symbolKeyHeading(key.scope),
              abbreviationsTitle: keys.ABBREVIATIONS_TITLE,
              style,
            },
          };
    if (n === keys.COVER_SHEET) {
      const parsed: ModelObject[] = [];
      for (const o of print.objects) {
        const r = parseStoredObject(o);
        if (r.ok) parsed.push(r.object);
      }
      const layout = cover.coverLayout({
        size: print.data.size,
        sheets: print.sheets,
        titleBlock: print.titleBlock,
        notes: print.notes,
        keyHeight: key === null ? null : keys.sheetKeyHeight(key),
        workArea: area.workAreaPlan({ objects: parsed }),
      });
      next = { ...next, cover: { layout, style } };
    }
    pages.set(n, next);
  }
}
