// EZD-917 (S12 Layout "plan card with linked boxes (right)"; S12 Controls Plan card box click; vault/build/assumptions/
// EZD-917.md Settled "Plan card": "Read-only: the floor's cabinet runs drawn as EZD-404 plan strips, fitted to the
// card"): the plan card's runs, read on the server so the page ships plain rectangles and no geometry code. Each run is
// laid out by EZD-404's cabinetRunLayout (run inches: x along the run, depth out from the wall).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cabinetRunLayout,
  parseStoredObject,
  type CabinetRun,
  type CabinetSlot,
  type ModelObject,
} from '@ezdraft/geometry';
import type { Database } from '../db/database.types';
import type { PlanBox, PlanRun, SupplierPlan } from '../../lib/supplier/tags';

const PAGE = 1000;

/** Every object of the project's working copy that parses, in object id order. */
async function readObjects(client: SupabaseClient<Database>, projectId: string): Promise<ModelObject[]> {
  const out: ModelObject[] = [];
  let after: string | null = null;
  for (;;) {
    const base = client
      .from('model_object')
      .select('object_id, type, schema_version, data')
      .eq('project_id', projectId)
      .eq('deleted', false);
    const { data, error } = await (after === null ? base : base.gt('object_id', after))
      .order('object_id')
      .limit(PAGE);
    if (error) throw error;
    for (const r of data) {
      const parsed = parseStoredObject({
        id: r.object_id,
        type: r.type,
        schema_version: r.schema_version,
        data: r.data,
      });
      if (parsed.ok) out.push(parsed.object);
    }
    if (data.length < PAGE) return out;
    after = data[data.length - 1]!.object_id;
  }
}

const boxOf = (s: CabinetSlot): PlanBox => ({
  id: s.id,
  code: s.code,
  row: s.row,
  isBox: s.kind === 'box',
  appliance: s.boxType === 'appliance_panel',
  x: s.x,
  width: s.width,
  depth: s.depth,
});

/** The plan card's runs from the model's objects, in model order (every floor). */
export function supplierPlanOf(objects: readonly ModelObject[]): SupplierPlan {
  const runs: PlanRun[] = objects
    .filter((o): o is CabinetRun => o.type === 'cabinet_run')
    .map((run) => {
      const layout = cabinetRunLayout(run, objects);
      return {
        id: run.id,
        name: run.data.attributes.name,
        wall: layout.wall,
        boxes: [...layout.base, ...layout.upper].map(boxOf),
      };
    });
  return { runs };
}

export async function readSupplierPlan(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<SupplierPlan> {
  return supplierPlanOf(await readObjects(client, projectId));
}
