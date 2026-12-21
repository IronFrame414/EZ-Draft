// EZD-204a Build step 4 (vault/plans/EZD-204a.md section 1, Decided "createOpeningData", "autoRoughOpening",
// "Flips", "isOpeningFlagged", "isVerticalLine / leftEndIsLow", "Hand meaning", "Swing meaning"; Q-0630 question 1
// row 3, rows 4, 5, 6; Q-0633 G6; Q-0641 rows 1, 3; Q-0642 rows 2, 3; 03g): new openings, flips and the left end.
import type {
  DoorSwing,
  ModelObject,
  ObjectStatus,
  OpeningData,
  OpeningKind,
  Point,
} from '../schema';
import type { WallObject } from '../walls/wall';
import { offsetOfPoint } from '../walls/frame';

export type OpeningObject = Extract<ModelObject, { type: 'opening' }>;

type Size = { width: number; height: number };

export const DEFAULT_DOOR_SIZE: Readonly<Size> = Object.freeze({ width: 36, height: 80 });

export const DEFAULT_WINDOW_SIZE: Readonly<Size> = Object.freeze({ width: 36, height: 48 });

export const DEFAULT_WINDOW_SILL_IN = 36;

// EZD-650 (phase-57 EZD-650 "A 16 ft garage door"; vault/build/assumptions/EZD-650.md): 16 ft by 7 ft, from the floor.
export const DEFAULT_GARAGE_DOOR_SIZE: Readonly<Size> = Object.freeze({ width: 192, height: 84 });

/** The kind's starting size: a door's, a window's or a garage door's; a cased opening starts at a door's (EZD-3005). */
export function defaultOpeningSize(kind: OpeningKind): Readonly<Size> {
  return kind === 'door' || kind === 'cased_opening'
    ? DEFAULT_DOOR_SIZE
    : kind === 'garage_door'
      ? DEFAULT_GARAGE_DOOR_SIZE
      : DEFAULT_WINDOW_SIZE;
}

// EZD-650 (vault/build/assumptions/EZD-650.md): a garage door is made to the opening, so its rough opening is its size
// (replaces EZD-644's window allowance).
export function autoRoughOpening(kind: OpeningKind, size: Size): Size {
  if (kind === 'garage_door') return { width: size.width, height: size.height };
  // EZD-3005 (vault/build/assumptions/EZD-3005.md): a cased opening is framed as a door is.
  return kind === 'door' || kind === 'cased_opening'
    ? { width: size.width + 2, height: size.height + 2.5 }
    : { width: size.width + 0.5, height: size.height + 0.5 };
}

export function createOpeningData(input: {
  kind: OpeningKind;
  host: WallObject;
  center: Point;
  swing?: DoorSwing;
  // EZD-214: the phase view's status for a new opening; Existing when not given.
  status?: ObjectStatus;
}): OpeningData {
  const door = input.kind === 'door';
  const size = defaultOpeningSize(input.kind);
  return {
    // EZD-3005: the centre as given and its offset along the host from the host's start.
    geometry: {
      center: { x: input.center.x, y: input.center.y },
      hostWallId: input.host.id,
      axis: null,
      offset: offsetOfPoint(input.host, input.center),
    },
    status: input.status ?? 'existing',
    level: input.host.data.level,
    attributes: {
      kind: input.kind,
      width: size.width,
      height: size.height,
      roughOpening: autoRoughOpening(input.kind, size),
      sillHeight: input.kind === 'window' ? DEFAULT_WINDOW_SILL_IN : 0,
      swing: door ? (input.swing ?? 'left') : null,
      hand: door ? 'left' : null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  };
}

const toggle = (side: 'left' | 'right'): 'left' | 'right' => (side === 'left' ? 'right' : 'left');

export function flipSwing(o: OpeningObject): OpeningObject | null {
  const a = o.data.attributes;
  if (a.kind !== 'door' || a.swing === null) return null;
  return { ...o, data: { ...o.data, attributes: { ...a, swing: toggle(a.swing) } } };
}

export function flipHand(o: OpeningObject): OpeningObject | null {
  const a = o.data.attributes;
  if (a.kind !== 'door' || a.hand === null) return null;
  return { ...o, data: { ...o.data, attributes: { ...a, hand: toggle(a.hand) } } };
}

export function isOpeningFlagged(o: OpeningObject): boolean {
  return o.data.geometry.hostWallId === null;
}

export { isVerticalLine, leftEndIsLow } from './line-ends';
