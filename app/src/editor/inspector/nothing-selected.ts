// EZD-3066 (2.5D build spec "Input and editing > Inspector fields", Nothing selected row "Default mounting heights,
// island height, model counts, room area"; "Geometry and height rules > Device mounting defaults (editable)"; "Project
// and levels" defaults.islandBaseHeight "Default 34 1/2"; AC-EZD-3066-1..3; vault/build/assumptions/EZD-3066.md): what
// the inspector shows with nothing selected, and the edit of one project default. The values are the project's Defaults
// rows (EZD-3003); placement reads them at each click (EZD-3022), so a change here moves later placements only, never a
// placed device. Pure: no React, no DOM, loaded with the lazy inspector panel only.
import {
  ISLAND_BASE_HEIGHT_DEFAULT,
  outlineAreaSqIn,
  parseLength,
  type Point,
} from '@ezdraft/geometry';
import { MOUNTING_DEFAULTS, type MountingDefaultKey } from '@ezdraft/geometry/electrical';
import type { EffectiveDefaults } from '../../lib/defaults/values';
import type { MessageKey } from '../../server/messages/catalog';
import type { ProjectDefaults } from '../project-defaults';
import type { ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { idKey } from '../shared/ids';

/** The project defaults this panel edits: the five mounting heights in the spec table's order, then the island. */
export type NothingDefaultKey = MountingDefaultKey | 'island_base_height';

export const NOTHING_DEFAULT_KEYS: readonly NothingDefaultKey[] = [
  'mounting_receptacle',
  'mounting_switch',
  'mounting_dedicated_receptacle',
  'mounting_wall_sconce',
  'mounting_ice_maker_box',
  'island_base_height',
];

const SPEC_VALUE: Readonly<Record<NothingDefaultKey, number>> = {
  ...MOUNTING_DEFAULTS,
  island_base_height: ISLAND_BASE_HEIGHT_DEFAULT,
};

/** The project's value of one default, in inches: a row not set or not a positive number reads as the spec's. */
export function defaultInches(defaults: EffectiveDefaults | null, key: NothingDefaultKey): number {
  const v = defaults?.[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : SPEC_VALUE[key];
}

export type ModelCounts = { walls: number; openings: number; cabinets: number; devices: number };
export type RoomAreaRow = { id: string; name: string; areaSqFt: number };

// The object type each count reads. A cabinet is one box (a run is the row boxes stand in, not a cabinet).
const COUNTED: Readonly<Record<string, keyof ModelCounts>> = {
  wall: 'walls',
  opening: 'openings',
  cabinet_box: 'cabinets',
  device: 'devices',
};

/** The walls, openings, cabinets and devices on the floor `level`. */
export function modelCounts(objects: Objects, level: string): ModelCounts {
  const out: ModelCounts = { walls: 0, openings: 0, cabinets: 0, devices: 0 };
  const lvl = idKey(level);
  for (const v of objects.values()) {
    const k = COUNTED[v.type];
    const l = v.data.level;
    if (k !== undefined && typeof l === 'string' && idKey(l) === lvl) out[k] += 1;
  }
  return out;
}

/** Square feet to one decimal, halves up. */
export const areaTenths = (sqIn: number): number => Math.round((sqIn / 144) * 10 + 1e-9) / 10;

/** Each room on the floor `level`, by name, with its area in square feet to one decimal. */
export function roomAreas(objects: Objects, level: string): RoomAreaRow[] {
  const lvl = idKey(level);
  const out: RoomAreaRow[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'room' || typeof v.data.level !== 'string' || idKey(v.data.level) !== lvl)
      continue;
    const boundary = (v.data.geometry as { boundary?: Point[] } | undefined)?.boundary ?? [];
    const name = (v.data.attributes as { name?: unknown } | undefined)?.name;
    out.push({
      id,
      name: typeof name === 'string' ? name : '',
      areaSqFt: boundary.length < 3 ? 0 : areaTenths(outlineAreaSqIn(boundary)),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** The area as the line shows it: 171.3, grouped by commas past 999. */
export const areaText = (sqFt: number): string =>
  sqFt.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export type DefaultEditDeps = {
  store: Pick<ModelStore, 'pushStep'>;
  defaults: Pick<ProjectDefaults, 'get' | 'apply' | 'refresh'>;
  // Saves the project's values (PATCH /api/projects/<id>/settings); resolves false when the save was refused.
  save: (values: Record<string, number>) => Promise<boolean>;
  // Called when a save is refused, after the values are read back from the server.
  onFailed?: () => void;
};

/**
 * Sets one project default from what was typed: null when done or unchanged, else the refusal to show. The change is
 * one undo step: Undo puts the value before back, Redo the new one, each saved for the project.
 */
export function editProjectDefault(
  deps: DefaultEditDeps,
  key: NothingDefaultKey,
  text: string,
): MessageKey | null {
  const r = parseLength(text, 'positive');
  if (!r.ok) return 'office.length.refused';
  const before = defaultInches(deps.defaults.get(), key);
  if (r.inches === before) return null;
  // A refused save reads the project's values back, so the panel and placement show what is saved.
  const failed = () => {
    void deps.defaults.refresh().then(() => deps.onFailed?.());
  };
  const set = (inches: number) => {
    deps.defaults.apply({ [key]: inches });
    void deps.save({ [key]: inches }).then((ok) => (ok ? undefined : failed()), failed);
  };
  set(r.inches);
  deps.store.pushStep({ undo: () => set(before), redo: () => set(r.inches) });
  return null;
}

/** The project settings save of some per-project defaults, with this tab's edit lock. */
export function saveProjectDefaults(
  projectId: string,
  lockEpoch: () => number,
  fetchImpl: typeof fetch = fetch,
): (values: Record<string, number>) => Promise<boolean> {
  return async (values) => {
    try {
      const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ defaults: values, lockEpoch: lockEpoch() }),
      });
      return res.status === 200;
    } catch {
      return false;
    }
  };
}
