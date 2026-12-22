// EZD-227 Build (blocking.ts): a dragged or placed blocking, by the opening's slide and place rules (moves/slide.ts).
// EZD-3013: apart from blocking.ts so the editor's first download, which draws and re-hosts blocking but does not
// drag or place it, does not take moves/slide.ts with it (CLAUDE.md rule 11; e2e EZD-2080).
import { placeOnWall, slideOpening } from '../moves/slide';
import type { ModelObject, Point } from '../schema';
import type { WallObject } from '../walls/wall';
import { asOpening, blockingHostUpdates, wallsOnly, type BlockingObject } from './blocking';

// A dragged blocking: along its host within the capture, onto another near wall, or left at its last spot when the
// target is off every wall (slideOpening). The result is re-hosted as the wall edits re-host it.
export function slideBlocking(input: {
  blocking: BlockingObject;
  objects: readonly ModelObject[];
  target: Point;
  captureIn: number;
}): BlockingObject {
  const b = input.blocking;
  const walls = wallsOnly(input.objects);
  const center = slideOpening({
    opening: asOpening(b),
    objects: walls,
    target: input.target,
    captureIn: input.captureIn,
  });
  const moved: BlockingObject = {
    ...b,
    data: { ...b.data, geometry: { ...b.data.geometry, center } },
  };
  return (
    blockingHostUpdates({
      level: b.data.level,
      walls,
      previousWalls: walls,
      blockings: [moved],
    })[0] ?? moved
  );
}

// The blocking a click, a lone move or a wall-unselected move puts at `target` on its host (placeOnWall), or null when refused.
export function placeBlockingOnWall(
  b: BlockingObject,
  wall: WallObject,
  objects: readonly ModelObject[],
  target: Point,
): Point | null {
  return placeOnWall(asOpening(b), wall, wallsOnly(objects), target);
}
