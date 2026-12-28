// EZD-3024 (2.5D build spec "Input and editing > Editing": "Deleting a wall deletes the openings, cabinets and devices
// it hosts; the user is warned with the count first"; AC-EZD-3024-1 to -4; vault/build/assumptions/EZD-3024.md): what
// deleting walls takes with it. Hosted are the openings whose hostWallId is the wall, the cabinet run members hosted on
// either face of it (EZD-3006 geometry.host; a member with no place of its own stands in its run, so it goes when its
// run's hostWallId is the wall) and the devices whose geometry.host is the wall (EZD-3008). Floor and ceiling devices,
// run-side devices, blocking and wall fixtures are not hosted here. Pure; values that fail `parseStoredObject` are
// skipped. EZD-3059: a peninsula attached to a deleted wall is not hosted by it; it stays, as an island.
import {
  CURRENT_SCHEMA_VERSION,
  isCabinetRunMember,
  parseStoredObject,
  removeFromCabinetRun,
  type CabinetRun,
  type ModelObject,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';

export type WallCascade = {
  /** The hosted objects that go with the walls and were not chosen themselves; the dialog's count. */
  readonly hosted: readonly string[];
  /** The runs that lose members, kept with their rows updated (an emptied run stays, as cabinetDeleteChanges leaves it). */
  readonly runs: readonly Change[];
  /** EZD-3059: the peninsulas whose attached wall goes, kept in place as islands (not in `runs`, not counted). */
  readonly detached: readonly Change[];
};

const NONE: WallCascade = { hosted: [], runs: [], detached: [] };

const runChange = (run: CabinetRun): Change => ({
  id: run.id,
  value: {
    type: run.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: run.data as unknown as Record<string, unknown>,
  },
});

type HostRef = { kind?: unknown; wallId?: unknown };

const hostOf = (o: ModelObject): HostRef | null => {
  const g = (o.data as { geometry?: { host?: unknown } }).geometry;
  const h = g?.host;
  return typeof h === 'object' && h !== null ? (h as HostRef) : null;
};

const onWall = (h: HostRef | null, walls: ReadonlySet<string>): boolean =>
  h !== null &&
  h.kind === 'wall' &&
  typeof h.wallId === 'string' &&
  walls.has(h.wallId.toLowerCase());

// EZD-3059 (ticket spec_ref: "Deleting the attached wall leaves the run in place as an island"): the run with no
// attached wall and kind island when its attached wall is among `walls`, else null. Not hosted, so not counted.
function detachFrom(run: CabinetRun, walls: ReadonlySet<string>): CabinetRun | null {
  const attached = run.data.attributes.attachedWallId;
  if (attached === undefined || !walls.has(attached.toLowerCase())) return null;
  const { attachedWallId: _gone, ...rest } = run.data.attributes;
  void _gone;
  return { ...run, data: { ...run.data, attributes: { ...rest, kind: 'island' } } };
}

/**
 * The cascade of deleting `targets` (the ids the delete removes) on `level`: the hosted objects of the walls among
 * them, and the cabinet run changes that keep the runs' rows naming only boxes still in the model.
 */
export function wallCascade(
  objects: Objects,
  level: string,
  targets: readonly string[],
): WallCascade {
  const lvl = level.toLowerCase();
  const chosen = new Set(targets.map((id) => id.toLowerCase()));
  const walls = new Set<string>();
  const models: ModelObject[] = [];
  for (const [id, v] of objects) {
    const l = v.data.level;
    if (typeof l !== 'string' || l.toLowerCase() !== lvl) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok) continue;
    models.push(r.object);
    if (r.object.type === 'wall' && chosen.has(id.toLowerCase())) walls.add(id.toLowerCase());
  }
  if (walls.size === 0) return NONE;

  const runs = models.filter((o): o is CabinetRun => o.type === 'cabinet_run');
  const runOfMember = new Map<string, CabinetRun>();
  for (const run of runs)
    for (const m of [...run.data.attributes.base, ...run.data.attributes.upper])
      runOfMember.set(m.toLowerCase(), run);
  const runOnWall = (run: CabinetRun | undefined) =>
    run !== undefined &&
    run.data.geometry.hostWallId !== null &&
    walls.has(run.data.geometry.hostWallId.toLowerCase());

  const hosted: string[] = [];
  const goneMembers: string[] = [];
  for (const o of models) {
    const key = o.id.toLowerCase();
    if (chosen.has(key)) {
      if (isCabinetRunMember(o)) goneMembers.push(o.id);
      continue;
    }
    let goes = false;
    if (o.type === 'opening') {
      const w = o.data.geometry.hostWallId;
      goes = w !== null && walls.has(w.toLowerCase());
    } else if (o.type === 'device') {
      goes = onWall(hostOf(o), walls);
    } else if (isCabinetRunMember(o)) {
      const h = hostOf(o);
      goes = h === null ? runOnWall(runOfMember.get(key)) : onWall(h, walls);
      if (goes) goneMembers.push(o.id);
    }
    if (goes) hosted.push(o.id);
  }

  const runChanges: Change[] = [];
  const detached: Change[] = [];
  for (const run of runs) {
    if (chosen.has(run.id.toLowerCase())) continue;
    const trimmed = removeFromCabinetRun(run, goneMembers);
    // EZD-3059: a peninsula whose attached wall goes stays where it is, with its cabinets, as an island.
    const loose = detachFrom(trimmed ?? run, walls);
    if (loose !== null) {
      detached.push(runChange(loose));
      continue;
    }
    const next = trimmed;
    if (next === null) continue;
    runChanges.push({
      id: run.id,
      value: {
        type: next.type,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: next.data as unknown as Record<string, unknown>,
      },
    });
  }
  return { hosted, runs: runChanges, detached };
}
