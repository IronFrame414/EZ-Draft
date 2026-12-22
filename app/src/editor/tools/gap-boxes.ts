// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the gap boxes (EZD-210a; vault/plans/EZD-210a.md
// section 3 C22-C24, Decided "Gap box", "Gap size text"), moved unchanged out of gap.ts. The drawing shell in the
// editor's first download shows them before the drawing engine loads; absorb, keep and pick mode stay in gap.ts,
// which loads with the engine. Pure.
import {
  findClosures,
  formatLength,
  pointsEqual,
  sameBoundary,
  type GapReport,
  type Point,
  type RoomObject,
  type WallObject,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { Objects } from '../model/patches';
import { toModelObjects } from './object-change';
import { sameId } from '../shared/ids';

export type GapAction = 'absorb' | 'keep';

export type GapBox = {
  wallIds: string[];
  at: Point;
  gap: Point;
  sizeIn: number;
  displayIn: number;
  sizeText: string;
  actions: GapAction[];
  note: MessageKey | null;
};

export function gapSizeText(displayIn: number): string {
  return displayIn === 12 ? '12"' : formatLength(displayIn, 16);
}

function freeStart(walls: readonly WallObject[], report: GapReport): Point {
  const first = walls.find((w) => sameId(w.id, report.wallIds[0] ?? ''));
  const second = walls.find((w) => sameId(w.id, report.wallIds[1] ?? ''));
  if (!first) return { x: 0, y: 0 };
  const { start, end } = first.data.geometry;
  if (!second) return { x: start.x, y: start.y };
  const g = second.data.geometry;
  const joined = pointsEqual(start, g.start) || pointsEqual(start, g.end);
  const p0 = joined ? end : start;
  return { x: p0.x, y: p0.y };
}

export function gapBoxes(
  objects: Objects,
  level: string,
  opts: { canEdit: boolean; drawingWallIds: readonly string[] },
): GapBox[] {
  const lvl = level.toLowerCase();
  const model = toModelObjects(objects, level);
  const walls = model.filter((o): o is WallObject => o.type === 'wall');
  const rooms = model.filter(
    (o): o is RoomObject => o.type === 'room' && o.data.level.toLowerCase() === lvl,
  );
  const drawing = new Set(opts.drawingWallIds.map((id) => id.toLowerCase()));
  const boxes: GapBox[] = [];
  for (const report of findClosures(walls, level)) {
    if (report.kind !== 'gap') continue;
    if (report.wallIds.some((id) => drawing.has(id.toLowerCase()))) continue;
    const resolved = rooms.some(
      (r) =>
        r.data.closureOverride !== null &&
        pointsEqual(r.data.closureOverride.gap, report.gap) &&
        sameBoundary(r.data.geometry.boundary, report.boundary),
    );
    if (resolved) continue;
    const p0 = freeStart(walls, report);
    const actions: GapAction[] = !opts.canEdit
      ? []
      : report.parallelWallIds.length > 0
        ? ['absorb', 'keep']
        : ['keep'];
    boxes.push({
      wallIds: [...report.wallIds],
      at: { x: p0.x - report.gap.x / 2, y: p0.y - report.gap.y / 2 },
      gap: { x: report.gap.x, y: report.gap.y },
      sizeIn: report.sizeIn,
      displayIn: report.displayIn,
      sizeText: gapSizeText(report.displayIn),
      actions,
      note: opts.canEdit && actions.length === 1 ? 'office.tools.gap.use_move' : null,
    });
  }
  return boxes;
}
