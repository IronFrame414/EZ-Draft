// EZD-1114 (AC-EZD-1114-1 "An approved but not client-ready render is not returned by the client-visible render query
// used by EZD-1203."; S08b Validation "Only approved, client-ready renders reach the share link"; S08b Controls Mark
// client-ready "Step 2: the render can appear on the share link and selections PDF"; 05-screens Q-0080; 13b R2;
// vault/build/assumptions/EZD-1114.md Settled "Client-visible query"). The one query that answers which renders of a
// project a client may see: client-ready only (never Needs review, Approved, Rejected, Outdated or Hidden), and never a
// cost field. The share link (EZD-1203) and the selections PDF read renders only through it; they sign the paths.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type { RenderTier } from './renders';

type Client = SupabaseClient<Database>;

export type ClientRender = {
  id: string;
  /** Stored without its hyphen (K01). */
  code: string | null;
  name: string | null;
  renderNo: number;
  tier: RenderTier;
  outputPath: string;
  previewPath: string;
  thumbPath: string;
  clientReadyAt: string | null;
  /** EZD-1119: the design option the render shows (a model object id), null on the base model. */
  designOptionId: string | null;
};

/** The only status a client sees. */
export const CLIENT_VISIBLE_STATUS = 'client_ready';

// No cost_usd, no inputs, no instructions, no people: what a client page draws and nothing more.
// EZD-1119: and the design option (R1.0 prints its name).
const COLUMNS =
  'id, code, name, render_no, tier, output_path, preview_path, thumb_path, client_ready_at, design_option_id';

/** The project's client-ready renders, oldest first. */
export async function listClientRenders(client: Client, projectId: string): Promise<ClientRender[]> {
  const { data, error } = await client
    .from('render')
    .select(COLUMNS)
    .eq('project_id', projectId)
    .eq('status', CLIENT_VISIBLE_STATUS)
    .order('render_no', { ascending: true });
  if (error) throw error;
  return (data ?? []).flatMap((r) =>
    r.output_path === null || r.preview_path === null || r.thumb_path === null
      ? []
      : [
          {
            id: r.id,
            code: r.code,
            name: r.name,
            renderNo: r.render_no,
            tier: r.tier as RenderTier,
            outputPath: r.output_path,
            previewPath: r.preview_path,
            thumbPath: r.thumb_path,
            clientReadyAt: r.client_ready_at,
            designOptionId: r.design_option_id,
          },
        ],
  );
}
