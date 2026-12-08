// EZD-670 (Q-0791; phase-58 EZD-670 "R3-006 (EZD-611b) and EB-034 (EZD-618) appear when a Porch or lanai or Sunroom
// room has a New wall or opening along its edges; R3-047 (EZD-611c) reads what a window faces from a Porch or lanai or
// Sunroom room on the other side of its wall, with how open that space is still typed"; vault/build/assumptions/
// EZD-670.md Settled "R3-006, EB-034 and R3-047"): what the FBC rules read of Porch or lanai and Sunroom rooms. The NEC
// readings live in the geometry package's NEC slots. This file imports no rule file, so each of them may import it.
import type { ModelObject, RuleContext } from '@ezdraft/geometry';
import { codeText, isDemo, isNew, modelIndex, roomTypeOf, type OpeningObject, type RoomObject } from './model-index';

const lower = (id: string) => id.toLowerCase();

/** A Porch or lanai or a Sunroom room (enclosed under a roof when a New wall or opening is drawn along it). */
const isPorchOrSunroom = (o: ModelObject): o is RoomObject =>
  o.type === 'room' && !isDemo(o) && (roomTypeOf(o) === 'porch_lanai' || roomTypeOf(o) === 'sunroom');

/**
 * R3-006 and EB-034 (Reminders): a Porch or lanai or Sunroom room with a New wall along one of its edges, or a New
 * opening into it (hosted on a wall along its edges).
 */
export function enclosedPorchOrSunroom(o: ModelObject, ctx: RuleContext): boolean {
  if (!isPorchOrSunroom(o)) return false;
  const ix = modelIndex(ctx.model);
  const mine = (r: RoomObject) => lower(r.id) === lower(o.id);
  for (const x of ctx.model.objects) {
    if (isDemo(x) || !isNew(x)) continue;
    if (x.type === 'wall' && ix.bordersOf(x).some((b) => mine(b.room))) return true;
    if (x.type === 'opening' && ix.roomsOfOpening(x).some(mine)) return true;
  }
  return false;
}

/**
 * R3-047 (and R3-080, which reads R3-047's value): what a window faces, from the plan when a Porch or lanai room
 * (a roofed porch) or a Sunroom room lies along its wall at its position; undefined when none does.
 */
export function planWindowFaces(o: OpeningObject, ctx: RuleContext): 'roofed_porch' | 'sunroom' | undefined {
  const rooms = modelIndex(ctx.model).roomsOfOpening(o);
  if (rooms.some((r) => roomTypeOf(r) === 'porch_lanai')) return 'roofed_porch';
  if (rooms.some((r) => roomTypeOf(r) === 'sunroom')) return 'sunroom';
  return undefined;
}

/** What a window faces: from the plan (planWindowFaces), else its typed Window faces value. */
export const windowFaces = (o: OpeningObject, ctx: RuleContext): string | undefined =>
  planWindowFaces(o, ctx) ?? codeText(o, 'window_faces');
