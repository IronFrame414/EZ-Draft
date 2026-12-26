// EZD-3108 (2.5D build spec "Takeoff > Building materials": "Studs: new walls: length / 16" + 1, plus 2 per corner and
// per wall end, plus king and jack studs per opening" and "Plates: new walls: wall length x 3 (one bottom, two top)";
// AC-EZD-3108-1 to -4; vault/build/assumptions/EZD-3108.md): the stud and plate lines, from New walls only, the same
// in both scopes (EZD-3097). Per New wall, with the stud spacing on center from the Defaults (EZD-3106, 16" when not
// given):
// - studs: its length / spacing, rounded up to a whole stud, + 1; plus 4 for each opening in it that is not Demo (a king
//   and a jack stud on each side); the studs an opening replaces are not taken off (the spec's rule only adds);
// - end studs: 2 for each end of a New wall, a free end or a corner alike; a corner shared by New walls (their stored
//   lines meet end to end) is counted once, with the first of them in model order;
// - plates: its length x 3, LF to the nearest 0.1.
// The length is the wall's stored line (its inside face). A wall's lines go to the first room (model order, not Demo)
// whose outline runs along one of its faces, else "Not in a room", as the demo wall lines do (demo.ts). Pure: no DOM,
// no Node API.
import type { ModelObject } from '../schema';
import { COMPARISON_TOLERANCE_IN, pointsEqual } from '../tolerance';
import { wallLength } from '../walls/wall';
import { roomFacePieces, roundTenth, roundUpWhole, type TakeoffSettings } from './takeoff';

export const TAKEOFF_FRAMING_ITEMS = ['studs', 'plates'] as const;
export type TakeoffFramingItem = (typeof TAKEOFF_FRAMING_ITEMS)[number];

// The stud spacing on center when the Defaults give none (spec "length / 16"").
export const DEFAULT_STUD_SPACING_IN = 16;
// One king and one jack stud on each side of an opening.
export const STUDS_PER_OPENING = 4;
// Two studs at each end of a wall, a corner or a free end.
export const STUDS_PER_WALL_END = 2;

export type TakeoffFramingLine = {
  roomId: string | null;
  roomName: string | null;
  trade: 'framing';
  item: TakeoffFramingItem;
  key: '';
  unit: 'EA' | 'LF';
  qty: number;
  waste: null;
  total: number;
  count: null;
  // The walls measured, then the openings that added king and jack studs.
  sourceIds: string[];
};

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const IN_PER_FT = 12;
const PLATES_PER_WALL = 3;
const key = (id: string) => id.toLowerCase();
const notDemo = (o: { data: { status: string } }) => o.data.status !== 'demo';

export function framingTakeoff(
  objects: readonly ModelObject[],
  settings: Pick<TakeoffSettings, 'studSpacingIn'>,
): TakeoffFramingLine[] {
  const spacing = settings.studSpacingIn ?? DEFAULT_STUD_SPACING_IN;
  const rooms = objects.filter((o): o is Room => o.type === 'room' && notDemo(o));
  const walls = objects.filter(
    (o): o is Wall =>
      o.type === 'wall' &&
      o.data.status === 'new' &&
      wallLength(o.data.geometry) > COMPARISON_TOLERANCE_IN,
  );
  const openings = objects.filter((o): o is Opening => o.type === 'opening' && notDemo(o));

  type Acc = { studs: number; inches: number; wallIds: string[]; openingIds: string[] };
  const accs = new Map<Room | null, Acc>();
  const seenEnds: { level: string; at: { x: number; y: number } }[] = [];
  for (const w of walls) {
    const room = rooms.find((r) => roomFacePieces(r, [w], []).length > 0) ?? null;
    const acc = accs.get(room) ?? { studs: 0, inches: 0, wallIds: [], openingIds: [] };
    accs.set(room, acc);
    const len = wallLength(w.data.geometry);
    const level = key(w.data.level);
    acc.studs += roundUpWhole(len / spacing) + 1;
    for (const end of [w.data.geometry.start, w.data.geometry.end]) {
      if (seenEnds.some((e) => e.level === level && pointsEqual(e.at, end))) continue;
      seenEnds.push({ level, at: end });
      acc.studs += STUDS_PER_WALL_END;
    }
    for (const o of openings) {
      const host = o.data.geometry.hostWallId;
      if (host === null || key(host) !== key(w.id)) continue;
      acc.studs += STUDS_PER_OPENING;
      acc.openingIds.push(o.id);
    }
    acc.inches += len;
    acc.wallIds.push(w.id);
  }

  const out: TakeoffFramingLine[] = [];
  for (const r of [...rooms, null]) {
    const acc = accs.get(r);
    if (acc === undefined) continue;
    const base = {
      roomId: r?.id ?? null,
      roomName: r?.data.attributes.name ?? null,
      trade: 'framing',
      key: '',
      waste: null,
      count: null,
    } as const;
    const plates = roundTenth((acc.inches * PLATES_PER_WALL) / IN_PER_FT);
    out.push(
      {
        ...base,
        item: 'studs',
        unit: 'EA',
        qty: acc.studs,
        total: acc.studs,
        sourceIds: [...acc.wallIds, ...acc.openingIds],
      },
      {
        ...base,
        item: 'plates',
        unit: 'LF',
        qty: plates,
        total: plates,
        sourceIds: [...acc.wallIds],
      },
    );
  }
  return out;
}
