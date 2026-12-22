'use client';
// EZD-139 (Q-0220; Q-0700 05 "Visual diff"; Q-0703; AC-EZD-139-1, -3, -4): the visual diff over the canvas while an
// old version is open. Changed objects get an amber outline; objects removed since get a red dashed outline; objects
// added since are not drawn (they are not in the old version on the canvas). Shapes come from the plan's own drawing
// list of the open version on the chosen floor (ARCH Drawing list, one shape source). Path data is written straight
// onto the elements at mount, on a change and on camera changes, never through React state (ARCH Plan canvas; 11
// rule 4), as the Assistant preview layer does. Nothing here takes a pointer.
// EZD-3092 (2.5D build spec "Versions"; AC-EZD-3092-2, -3): the compare adds moved (version-compare.ts). Added items
// are now drawn, from the working copy; moved items are drawn at their new place, from the working copy; changed and
// removed stay on the open version. Each has its own class and color token: changed amber, removed red dashed, added
// green, moved cobalt. Cabinets and devices are not in the plan's floor drawing list, so a cabinet is outlined by its
// footprint and an object with no drawn shape by a 12" square on its point (vault/build/assumptions/EZD-3092.md).
// Choosing a listed item fits the plan to the same outline (zoomToDiffItem).
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { cabinetFootprints, parseStoredObject, type ModelObject, type Point } from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { resolveOpenFloor } from '../floors/floors';
import { useChosenFloor } from '../floors/use-chosen-floor';
import type { FloorChoice } from '../floors/floors';
import type { Objects } from '../model/patches';
import { arcPoints, planDrawingList } from '../plan/batches';
import type { PlanCanvasHandle } from '../plan/controller';
import { fitView, zoom100Ppi, type Bounds } from '../plan/view';
import { xy, type OverlayElement } from '../tools/overlay';
import type { VersionDiff } from './version-diff';
import type { VersionView } from './version-view';
import styles from './VersionsPanel.module.css';
import { idKey, sameId } from '../shared/ids';

type Polyline = { readonly points: readonly Point[]; readonly closed: boolean };

export const DIFF_KINDS = ['changed', 'removed', 'added', 'moved'] as const;
export type DiffKind = (typeof DIFF_KINDS)[number];

export type DiffGeometry = { readonly [K in DiffKind]: readonly Polyline[] };

export type DiffPaths = { readonly [K in DiffKind]: string };

// The compare's lists; `moved` is absent from a plain version diff.
export type DiffInput = VersionDiff & { readonly moved?: readonly string[] };

export const EMPTY_DIFF_GEOMETRY: DiffGeometry = Object.freeze({
  changed: [],
  removed: [],
  added: [],
  moved: [],
});

// Half the side of the square drawn on the point of an object with no drawn shape (a device, a fixture).
export const POINT_MARK_HALF_IN = 6;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPoint = (v: unknown): v is Point =>
  isRecord(v) && typeof v.x === 'number' && typeof v.y === 'number';

const parsedOf = new WeakMap<Objects, ModelObject[]>();
function devicePointIn(objects: Objects, id: string): Point | null {
  let all = parsedOf.get(objects);
  if (all === undefined) {
    all = parsed(objects);
    parsedOf.set(objects, all);
  }
  const d = all.find((o) => o.type === 'device' && sameId(o.id, id));
  return d === undefined || d.type !== 'device' ? null : devicePlanPoint(d, all);
}

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, value] of objects) {
    const r = parseStoredObject({ id, type: value.type, schema_version: value.schemaVersion, data: value.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

// The outline of each wanted id (by idKey) on the chosen floor: every drawing-list item of it (a fill or hatch as its
// closed boundary, a line, an arc as its polyline; text is not outlined), a cabinet member's footprint, else a square
// on its point.
export function outlinesOf(
  objects: Objects,
  want: ReadonlySet<string>,
  chosenFloor: string | null,
): Map<string, Polyline[]> {
  const out = new Map<string, Polyline[]>();
  if (want.size === 0) return out;
  const level = resolveOpenFloor(objects, chosenFloor);
  if (level === null) return out;
  const push = (id: string, line: Polyline) => {
    const k = idKey(id);
    if (!want.has(k)) return;
    const list = out.get(k);
    if (list === undefined) out.set(k, [line]);
    else list.push(line);
  };
  for (const item of planDrawingList(objects, {}, null, level)?.items ?? []) {
    if (item.kind === 'fill') push(item.objectId, { points: item.points, closed: true });
    else if (item.kind === 'hatch') push(item.objectId, { points: item.boundary, closed: true });
    else if (item.kind === 'line') push(item.objectId, { points: [item.from, item.to], closed: false });
    else if (item.kind === 'arc')
      push(item.objectId, {
        points: arcPoints(item.center, item.radius, item.startAngle, item.endAngle),
        closed: false,
      });
  }
  const hasRun = [...objects.values()].some((v) => v.type === 'cabinet_run');
  if (hasRun)
    for (const f of cabinetFootprints(parsed(objects), level))
      if (!out.has(idKey(f.id))) push(f.id, { points: f.outline, closed: true });
  for (const [id, v] of objects) {
    const k = idKey(id);
    if (!want.has(k) || out.has(k)) continue;
    const g = v.data.geometry;
    const lvl = v.data.level;
    if (typeof lvl !== 'string' || !sameId(lvl, level) || !isRecord(g)) continue;
    // EZD-3013: a device's plan point is worked out from its host (devicePlanPoint).
    const p = v.type === 'device' ? devicePointIn(objects, id) : isPoint(g.point) ? g.point : isPoint(g.center) ? g.center : null;
    if (p === null) continue;
    const h = POINT_MARK_HALF_IN;
    push(id, {
      points: [
        { x: p.x - h, y: p.y - h },
        { x: p.x + h, y: p.y - h },
        { x: p.x + h, y: p.y + h },
        { x: p.x - h, y: p.y + h },
      ],
      closed: true,
    });
  }
  return out;
}

const keys = (ids: readonly string[] | undefined) => new Set((ids ?? []).map(idKey));

// The outlines of the compare on the chosen floor: changed and removed from the open version (`objects`), added and
// moved from the working copy (moved at its new place).
export function diffGeometry(
  objects: Objects,
  diff: DiffInput,
  chosenFloor: string | null,
  working: Objects | null = null,
): DiffGeometry {
  const moved = diff.moved ?? [];
  if (
    diff.changed.length === 0 &&
    diff.removed.length === 0 &&
    (working === null || (diff.added.length === 0 && moved.length === 0))
  )
    return EMPTY_DIFF_GEOMETRY;
  const changed = keys(diff.changed);
  const removed = keys(diff.removed);
  const added = keys(diff.added);
  const movedKeys = keys(moved);
  const old = outlinesOf(objects, new Set([...changed, ...removed]), chosenFloor);
  const now =
    working === null
      ? new Map<string, Polyline[]>()
      : outlinesOf(working, new Set([...added, ...movedKeys]), chosenFloor);
  const pick = (from: Map<string, Polyline[]>, ids: ReadonlySet<string>) =>
    [...from].filter(([k]) => ids.has(k)).flatMap(([, lines]) => lines);
  return {
    changed: pick(old, changed),
    removed: pick(old, removed),
    added: pick(now, added),
    moved: pick(now, movedKeys),
  };
}

function path(lines: readonly Polyline[], toScreen: (p: Point) => Point): string {
  return lines
    .filter((l) => l.points.length > 1)
    .map(
      (l) =>
        l.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xy(toScreen(p))}`).join(' ') +
        (l.closed ? ' Z' : ''),
    )
    .join(' ');
}

export function diffPaths(g: DiffGeometry, toScreen: (p: Point) => Point): DiffPaths {
  return {
    changed: path(g.changed, toScreen),
    removed: path(g.removed, toScreen),
    added: path(g.added, toScreen),
    moved: path(g.moved, toScreen),
  };
}

// Writes now and on every camera change; returns the unsubscribe.
export function bindDiffWrites(
  handle: Pick<PlanCanvasHandle, 'modelToScreen' | 'onCameraChange'>,
  els: { readonly [K in DiffKind]: OverlayElement },
  geometry: DiffGeometry,
): () => void {
  const write = () => {
    const p = diffPaths(geometry, (pt) => handle.modelToScreen(pt));
    for (const k of DIFF_KINDS) els[k].setAttribute('d', p[k]);
  };
  write();
  return handle.onCameraChange(write);
}

function boundsOf(lines: readonly Polyline[]): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const l of lines)
    for (const p of l.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

// EZD-3092 (AC-EZD-3092-3): choosing a listed item fits the plan to its outline: an added or moved item where the
// working copy has it, a changed or removed one where the open version has it. The region's size is read back from
// the view and its centre. False when the item has no outline on the chosen floor or the plan has no size yet.
export function zoomToDiffItem(
  handle: Pick<PlanCanvasHandle, 'getView' | 'getViewCenter' | 'getScale' | 'setView'>,
  item: { readonly id: string; readonly kind: DiffKind },
  objects: Objects,
  working: Objects | null,
  chosenFloor: string | null,
): boolean {
  const from = item.kind === 'added' || item.kind === 'moved' ? working : objects;
  if (from === null) return false;
  const bounds = boundsOf(outlinesOf(from, new Set([idKey(item.id)]), chosenFloor).get(idKey(item.id)) ?? []);
  const view = handle.getView();
  const centre = handle.getViewCenter();
  if (bounds === null || centre === null) return false;
  const size = {
    width: 2 * (centre.x - view.x) * view.ppi,
    height: 2 * (view.y - centre.y) * view.ppi,
  };
  if (!(size.width > 0 && size.height > 0)) return false;
  handle.setView(fitView(bounds, size, zoom100Ppi(handle.getScale())));
  return true;
}

export type DiffLayerProps = {
  view: VersionView;
  handle: PlanCanvasHandle;
  floors?: FloorChoice | null;
};

export function DiffLayer({ view, handle, floors }: DiffLayerProps): ReactElement | null {
  const state = useSyncExternalStore(view.subscribe, view.getState, view.getState);
  const chosen = useChosenFloor(floors);
  const geometry = useMemo(
    () =>
      state.objects !== null && state.diff !== null
        ? diffGeometry(state.objects, state.diff, chosen, state.working)
        : EMPTY_DIFF_GEOMETRY,
    [state.objects, state.diff, state.working, chosen],
  );
  const changedRef = useRef<SVGPathElement>(null);
  const removedRef = useRef<SVGPathElement>(null);
  const addedRef = useRef<SVGPathElement>(null);
  const movedRef = useRef<SVGPathElement>(null);
  const shown = state.viewing !== null && state.showChanges;
  useEffect(() => {
    const changed = changedRef.current;
    const removed = removedRef.current;
    const added = addedRef.current;
    const moved = movedRef.current;
    if (!shown || changed === null || removed === null || added === null || moved === null) return;
    return bindDiffWrites(handle, { changed, removed, added, moved }, geometry);
  }, [shown, geometry, handle]);
  if (!shown) return null;
  return (
    <div className={styles.diffLayer} data-testid="diff-layer">
      <svg className={styles.diffOverlay} aria-hidden="true">
        <path ref={removedRef} className={styles.diffRemoved} data-testid="diff-removed" />
        <path ref={changedRef} className={styles.diffChanged} data-testid="diff-changed" />
        <path ref={addedRef} className={styles.diffAdded} data-testid="diff-added" />
        <path ref={movedRef} className={styles.diffMoved} data-testid="diff-moved" />
      </svg>
    </div>
  );
}
