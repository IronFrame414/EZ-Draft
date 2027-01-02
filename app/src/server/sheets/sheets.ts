// EZD-701 (AC-EZD-701-1, -2): a project's permit set, read through the member's session so project RLS applies.
// Another company's project, or one outside the member's scope, reads as null.
import { SCHEDULE_OBJECT_TYPES, scheduleRowsOf, withScheduleSheets } from '../../lib/sheets/cabinet-schedule-table';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isScopeTrade } from '../../lib/projects/new-project';
import {
  newSheetNumber,
  parseStoredObject,
  SHEET_SET_KINDS,
  type SheetSetData,
  type SheetSetKind,
} from '@ezdraft/geometry';
import {
  defaultSheetSet,
  defaultSheetSetData,
  sheetsForSet,
  withCountertopSheets,
  withFloorSheets,
  type Sheet,
  type SheetFloor,
  type SheetSetSummary,
} from '../../lib/sheets/sheet-set';
import type { Database } from '../db/database.types';
import { tradeFacts, withTradeSheets, withoutMechanicalSheets } from '../../lib/sheets/trade-sheets';
import { withoutRcpSheet } from '../../lib/sheets/rcp-sheet-removed';
import { withDetailSheets } from '../../lib/sheets/detail-series';
import { latestRevision } from '../../lib/sheets/revisions';
import { loadPermitRevisions } from './issue-revision';

export async function loadProjectSheets(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<Sheet[] | null> {
  const { data, error } = await client
    .from('project')
    .select('scope_trades')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  return defaultSheetSet(data.scope_trades.filter(isScopeTrade));
}

// EZD-726 (S13 Set selector; 03b rule 3; AC-EZD-726-1): the set selector query. Exactly one permit set and one
// client set, permit first, each with its sheets. A set is the project's live sheet_set model object of that kind
// (the lowest id if a save ever left two); a kind with none stored, or whose object does not parse, is the default
// set. Read through the member's session so project and model_object RLS apply: another company's project, or one
// outside the member's scope, reads as null.
// EZD-703 (Q-0509): each floor after the lowest adds its copies of the floor-plan sheets (withFloorSheets), and a set
// returns its stored viewports and changed-viewport sheets (null while it has none).
// EZD-720 (AC-EZD-720-1, -2): the client set holds the countertop sheets (A8.0, A9.0) while the project has a live
// countertop piece; the permit set never does (withCountertopSheets).
// EZD-738 (AC-EZD-738-1): the permit set holds the plumbing and tile sheets while the model has that trade's data
// (withTradeSheets).
// EZD-3091 (AC-EZD-3091-2): no mechanical sheet; a saved set's M sheets are dropped as it opens, with their stored
// viewports and changed-viewport marks (withoutMechanicalSheets); every other sheet keeps its own.
// EZD-3090a (AC-EZD-3090a-1): no RCP sheet; a saved set's A-6 is dropped as it opens, with its viewports and
// changed-viewport marks (withoutRcpSheet).
// EZD-810: the permit set takes A5.0's continuation sheets (A5.1 ...) that placed details name (withDetailSheets).
// EZD-717: the permit set carries its issued revisions (permit_revision, oldest first) and its last issued version.
export async function loadProjectSheetSets(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<SheetSetSummary[] | null> {
  const project = await client
    .from('project')
    .select('scope_trades')
    .eq('id', projectId)
    .maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return null;
  const trades = project.data.scope_trades.filter(isScopeTrade);
  const rows = await client
    .from('model_object')
    .select('object_id, type, schema_version, data')
    .eq('project_id', projectId)
    .in('type', [
      'sheet_set',
      'floor',
      'countertop_piece',
      ...SCHEDULE_OBJECT_TYPES,
      // EZD-738: the objects that bring the trade sheets.
      'fixture',
      'tile_shower',
      'tile_layout',
    ])
    .eq('deleted', false)
    .order('object_id');
  if (rows.error) throw rows.error;
  // EZD-810: the sheets the placed details name (only the placement's sheet is read), with the revisions.
  const [revisions, placedRows] = await Promise.all([
    loadPermitRevisions(client, projectId),
    client
      .from('model_object')
      .select('sheet:data->placement->>sheet')
      .eq('project_id', projectId)
      .eq('type', 'detail')
      .eq('deleted', false),
  ]);
  if (placedRows.error) throw placedRows.error;
  // EZD-3075b: a detail placed before the renumbering names the old sheet (A5.1), read as the new one (A-4.1).
  const placed = placedRows.data.flatMap((r) => (typeof r.sheet === 'string' ? [newSheetNumber(r.sheet)] : []));
  // EZD-703 (Q-0509): the project's floors, by order then id (as the editor lists them), for the floor-plan copies.
  const floorRows: (SheetFloor & { order: number })[] = [];
  const stored = new Map<SheetSetKind, { id: string; data: SheetSetData }>();
  // EZD-707: the cabinet schedule's rows decide how many continuation sheets follow A4.0.
  const scheduleRows = scheduleRowsOf(
    rows.data.map((row) => ({ id: row.object_id, type: row.type, schema_version: row.schema_version, data: row.data })),
  ).length;
  // EZD-738: what the model holds of each trade.
  const facts = tradeFacts(
    rows.data.map((row) => ({ id: row.object_id, type: row.type, schema_version: row.schema_version, data: row.data })),
  );
  let pieces = 0;
  for (const row of rows.data) {
    if (row.type === 'countertop_piece') {
      const piece = parseStoredObject({ id: row.object_id, type: row.type, schema_version: row.schema_version, data: row.data });
      if (piece.ok) pieces++;
      continue;
    }
    if (row.type !== 'sheet_set' && row.type !== 'floor') continue;
    const parsed = parseStoredObject({
      id: row.object_id,
      type: row.type,
      schema_version: row.schema_version,
      data: row.data,
    });
    if (parsed.ok && parsed.object.type === 'floor') {
      floorRows.push({ id: parsed.object.id, name: parsed.object.data.name, order: parsed.object.data.order });
      continue;
    }
    if (!parsed.ok || parsed.object.type !== 'sheet_set') continue;
    const { id, data } = parsed.object;
    if (!stored.has(data.kind)) stored.set(data.kind, { id, data });
  }
  const floors: SheetFloor[] = floorRows
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, name }) => ({ id, name }));
  return SHEET_SET_KINDS.map((kind) => {
    const set = stored.get(kind);
    const d = withoutRcpSheet(withoutMechanicalSheets(set?.data ?? defaultSheetSetData(kind)));
    return {
      id: set?.id ?? null,
      kind,
      size: d.size,
      keyPlacement: d.keyPlacement,
      // EZD-717: the permit set's last issue is its newest permit_revision; the client set is never issued.
      lastIssuedVersionId:
        kind === 'permit' ? (latestRevision(revisions)?.modelVersionId ?? d.lastIssuedVersionId) : d.lastIssuedVersionId,
      revisions: kind === 'permit' ? revisions : [],
      sheets: withDetailSheets(
        withCountertopSheets(
          withTradeSheets(
            withScheduleSheets(withFloorSheets(sheetsForSet(kind, trades), floors), d.size, scheduleRows),
            kind,
            facts,
            floors,
          ),
          kind,
          pieces,
        ),
        kind,
        placed,
      ),
      viewports: d.viewports ?? null,
      viewportSheets: d.viewportSheets ?? null,
    };
  });
}
