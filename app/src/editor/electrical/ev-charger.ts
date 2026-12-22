// EZD-671 (Q-0791; phase-58 EZD-671 "Plan symbol: a 12 in. by 6 in. box with EV (standard drafting mark)";
// vault/build/assumptions/EZD-671.md Settled "EV charger symbol": "A 12 in. by 6 in. box on its wall face with EV at the
// centre"): an EV charger's box on the plan. Pure, free of editor stores and of messages, so the sheet modules that draw
// the plan marks (ceiling/detail-marks.ts) and the Serves pick (disconnect.ts) can use it. The inspector's half is
// inspector/kinds/ev-charger-view.ts.
import { type ModelObject, type Point } from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { wallSpotAt } from './panel-place';

type Device = Extract<ModelObject, { type: 'device' }>;

// ---- The plan box ----

/** The box: 12 in. along its wall face, 6 in. out from it. */
export const EV_BOX_IN = { width: 12, depth: 6 } as const;
export const EV_TEXT = 'EV';
/**
 * A charger's point picks the wall whose face it is within this distance of (the box's depth), the nearest first
 * (vault/build/assumptions/EZD-671.md Open "Which wall face").
 */
export const EV_WALL_REACH_IN = 6;

/**
 * The charger's box, corners in order, and its centre. On a wall: 12 in. along the wall centred on the point, from the
 * face on the point's side 6 in. out. On no wall (outdoors on a post): 12 in. along x and 6 in. along y, centred on
 * the point. EZD-3013: the point is the device's plan point (devicePlanPoint); null when it has none.
 */
export function evChargerBox(
  objects: readonly ModelObject[],
  device: Pick<Device, 'data'>,
): { ring: [Point, Point, Point, Point]; center: Point } | null {
  const p = devicePlanPoint(device, objects);
  if (p === null) return null;
  const hw = EV_BOX_IN.width / 2;
  const s = wallSpotAt(objects, device.data.level, p, EV_WALL_REACH_IN);
  if (s === null) {
    const hd = EV_BOX_IN.depth / 2;
    return {
      ring: [
        { x: p.x - hw, y: p.y - hd },
        { x: p.x + hw, y: p.y - hd },
        { x: p.x + hw, y: p.y + hd },
        { x: p.x - hw, y: p.y + hd },
      ],
      center: { x: p.x, y: p.y },
    };
  }
  const side = s.across < 0 ? -1 : 1;
  const face = s.mid + side * s.half;
  const out = face + side * EV_BOX_IN.depth;
  const at = (u: number, off: number): Point => ({
    x: s.on.x + s.axis.x * u + s.normal.x * off,
    y: s.on.y + s.axis.y * u + s.normal.y * off,
  });
  return {
    ring: [at(-hw, face), at(hw, face), at(hw, out), at(-hw, out)],
    center: at(0, (face + out) / 2),
  };
}
