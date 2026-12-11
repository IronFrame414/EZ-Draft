// EZD-917 (S12 Layout "plan card with linked boxes (right)"; S12 Controls Plan card box click; vault/build/assumptions/
// EZD-917.md Settled "Plan card": "Read-only: the floor's cabinet runs drawn as EZD-404 plan strips, fitted to the
// card"): the plan card's runs, read on the server so the page ships plain rectangles and no geometry code. Each run is
// laid out by EZD-404's cabinetRunLayout (run inches: x along the run, depth out from the wall).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cabinetRunFit,
  cabinetRunLayout,
  cabinetRunSummary,
  objectLookup,
  parseStoredObject,
  type CabinetRun,
  type CabinetSlot,
  type ModelObject,
} from '@ezdraft/geometry';
import type { Database } from '../db/database.types';
import { effectiveValue } from '../../lib/defaults/values';
import { loadTenantDefaults } from '../defaults/defaults';
import { bindingsOf, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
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

// EZD-919: the box's height, face layout and finish come from its stored object (the slot has no face layout).
const boxOf = (s: CabinetSlot, lookup: ReturnType<typeof objectLookup>): PlanBox => {
  const o = lookup(s.id);
  const a = o !== null && 'attributes' in o.data ? (o.data.attributes as Record<string, unknown>) : {};
  return {
    id: s.id,
    code: s.code,
    row: s.row,
    isBox: s.kind === 'box',
    appliance: s.boxType === 'appliance_panel',
    x: s.x,
    width: s.width,
    depth: s.depth,
    height: typeof a.height === 'number' ? a.height : undefined,
    faceLayout: typeof a.faceLayout === 'string' ? a.faceLayout : null,
    finish: typeof a.finish === 'string' ? a.finish : null,
  };
};

/**
 * The plan card's runs from the model's objects, in model order (every floor). EZD-919: each run carries its fit
 * against its wall (EZD-407: base row total, fillers' scribe, the Defaults fit tolerance, null counting as 0).
 */
export function supplierPlanOf(objects: readonly ModelObject[], tolerance: number | null = null): SupplierPlan {
  const lookup = objectLookup(objects);
  const runs: PlanRun[] = objects
    .filter((o): o is CabinetRun => o.type === 'cabinet_run')
    .map((run) => {
      const layout = cabinetRunLayout(run, objects);
      const summary = cabinetRunSummary(run, lookup);
      const fit =
        layout.wall === null
          ? null
          : cabinetRunFit({
              total: summary.total,
              wallLength: layout.wall.to - layout.wall.from,
              scribe: summary.scribe,
              tolerance,
            });
      return {
        id: run.id,
        name: run.data.attributes.name,
        wall: layout.wall,
        boxes: [...layout.base, ...layout.upper].map((s) => boxOf(s, lookup)),
        fit:
          fit === null
            ? null
            : { fits: fit.fits, total: fit.total, wallLength: fit.wallLength, scribe: fit.scribe, gap: fit.gap },
      };
    });
  return { runs };
}

export async function readSupplierPlan(
  client: SupabaseClient<Database>,
  projectId: string,
  tolerance: number | null = null,
): Promise<SupplierPlan> {
  return supplierPlanOf(await readObjects(client, projectId), tolerance);
}

/** EZD-919: the project's working copy objects, as the plan card reads them (Update plan to match builds from them). */
export const readPlanObjects = readObjects;

/** EZD-919: the Defaults cabinet fit tolerance in inches (EZD-407), null while not set (counts as 0). */
export async function readFitTolerance(client: SupabaseClient<Database>): Promise<number | null> {
  const v = effectiveValue('cabinet_fit_tolerance', await loadTenantDefaults(client));
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"): the Defaults the Supplier markup page reads, in
 * one read: the fit tolerance (as readFitTolerance) and the company key map its rail's tooltips and keys use. */
export async function readSupplierDefaults(
  client: SupabaseClient<Database>,
): Promise<{ tolerance: number | null; bindings: ShortcutBindings }> {
  const stored = await loadTenantDefaults(client);
  const v = effectiveValue('cabinet_fit_tolerance', stored);
  return {
    tolerance: typeof v === 'number' && Number.isFinite(v) ? v : null,
    bindings: bindingsOf(effectiveValue('keyboard_shortcuts', stored)),
  };
}
