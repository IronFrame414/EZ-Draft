// EZD-734 (Q-0179; Q-0782; AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled rows): the tile layout's
// client sign-off for the Sheets list, read through the member's session. The approval record comes from
// project_selection_offers (`tileSignoff`, 20261209150000_tile_signoff.sql: selection_set has no read policy); the
// approved version's document and the working copy are read under model_version and model_object RLS. The record and
// the working tile layouts start together (CLAUDE.md rule 11); the version waits on the record's version id, and the
// host rooms and walls on both sides' layouts. Another company's project, or one outside the member's scope, reads as
// 'not_found'; a project with no sign-off as null. No email, IP or signature path is read.
import type { SupabaseClient } from '@supabase/supabase-js';
import { tileLayoutChanged, tileSignoffIds, toTileSignoffRecord, type TileSignoff } from '../../lib/sheets/tile-signoff';
import { storedObjects, type StoredObject } from '../../lib/versions/cleanup';
import type { Database } from '../db/database.types';

type Db = SupabaseClient<Database>;

type Row = { object_id: string; type: string; schema_version: number; data: unknown };

const stored = (rows: readonly Row[]): StoredObject[] =>
  rows.map((r) => ({ id: r.object_id, type: r.type, schema_version: r.schema_version, data: r.data }));

export async function loadTileSignoff(client: Db, projectId: string): Promise<TileSignoff | null | 'not_found'> {
  const [record, layouts] = await Promise.all([
    client.rpc('project_selection_offers', { p_project: projectId }),
    client
      .from('model_object')
      .select('object_id, type, schema_version, data')
      .eq('project_id', projectId)
      .eq('type', 'tile_layout')
      .eq('deleted', false),
  ]);
  if (record.error) throw record.error;
  if (layouts.error) throw layouts.error;
  const data = record.data as Record<string, unknown> | null;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return 'not_found';
  const signoff = toTileSignoffRecord(data.tileSignoff);
  if (signoff === null) return null;

  const version = await client
    .from('model_version')
    .select('model_json')
    .eq('project_id', projectId)
    .eq('id', signoff.modelVersionId)
    .maybeSingle();
  if (version.error) throw version.error;
  const approved = version.data === null ? [] : storedObjects(version.data.model_json);
  const working = stored(layouts.data);

  // The host rooms and walls of the layouts on either side (the working copy's live rows only).
  const hosts = [...tileSignoffIds(approved, working)].filter(
    (id) => !working.some((o) => o.id.toLowerCase() === id),
  );
  if (hosts.length > 0) {
    const rows = await client
      .from('model_object')
      .select('object_id, type, schema_version, data')
      .eq('project_id', projectId)
      .in('object_id', hosts)
      .eq('deleted', false);
    if (rows.error) throw rows.error;
    working.push(...stored(rows.data));
  }

  return {
    printedName: signoff.printedName,
    approvedAt: signoff.approvedAt,
    timeZone: signoff.timeZone,
    changed: tileLayoutChanged(approved, working),
  };
}
