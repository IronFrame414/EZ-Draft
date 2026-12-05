// EZD-626 (vault/build/assumptions/EZD-626.md; EZD-616 Settled "Gas-fired appliance": the gas utility point stands
// for the outlet and its shutoff): the plan geometry the Fuel gas rules read. Pure functions of the model; the rules
// themselves are app-side (app/src/lib/code-check/rule-sets/fbc-fuel-gas.ts).
// - G-049, G-054: the plan distance from a gas utility point to the appliance's outline (0 when it lies inside).
// - G-044: a point strictly inside the swing of a live door on its level ("not behind a door").
// - G-024: the side and back clearances read from the appliance's typed "Listed clearances".
import { fixtureOutline } from '../../../fixtures/fixtures';
import { doorSymbol } from '../../../openings/door-symbol';
import { pointInRing } from '../../../rooms/area';
import type { ModelObject, Point } from '../../../schema';

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;

type Rect = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;

const levelOf = (o: ModelObject): string =>
  lower(String((o.data as { level?: unknown }).level ?? ''));
const isDemo = (o: ModelObject) => (o.data as { status?: unknown }).status === 'demo';

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The plan distance (inches) from a point to an outline: 0 inside it, else to its nearest edge. */
export function pointToOutline(p: Point, outline: readonly Point[]): number {
  if (pointInRing(p, outline)) return 0;
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    best = Math.min(best, segmentDistance(p, a, b));
  }
  return best;
}

/** The plan distance (inches) from a point to a fixture or hvac object's outline. */
export const pointToUnit = (p: Point, u: Rect): number => pointToOutline(p, fixtureOutline(u.data));

/**
 * G-044: true when the point lies strictly inside the quarter circle a live door on `level` sweeps (the EZD-204b door
 * symbol): nearer the hinge than the leaf's length and between its two leaf positions.
 */
export function inDoorSwing(p: Point, level: string, objects: readonly ModelObject[]): boolean {
  const walls = new Map<string, Extract<ModelObject, { type: 'wall' }>>();
  for (const o of objects) if (o.type === 'wall') walls.set(lower(o.id), o);
  for (const o of objects) {
    if (o.type !== 'opening' || o.data.attributes.kind !== 'door' || isDemo(o) || levelOf(o) !== lower(level)) continue;
    const host = o.data.geometry.hostWallId;
    const s = doorSymbol(o, host === null ? null : (walls.get(lower(host)) ?? null));
    if (s === null) continue;
    const dx = p.x - s.hinge.x;
    const dy = p.y - s.hinge.y;
    const d = Math.hypot(dx, dy);
    if (d <= tol || d >= s.radius - tol) continue;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    while (deg < s.startAngle) deg += 360;
    while (deg >= s.startAngle + 360) deg -= 360;
    if (deg > s.startAngle + tol && deg < s.endAngle - tol) return true;
  }
  return false;
}

export type ListedClearances = { side: number | null; back: number | null };

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
// A number after its word ("sides 1 in.") or before it ("1 in. sides"), never reaching past a comma or semicolon.
const labelled = (word: string): RegExp[] => [
  new RegExp(String.raw`(?:${word})[^\d,;]{0,12}?${NUMBER}`, 'i'),
  new RegExp(String.raw`${NUMBER}[^\d,;]{0,8}?(?:${word})`, 'i'),
];
const LABELLED: readonly [keyof ListedClearances, RegExp[]][] = [
  ['side', labelled('sides?')],
  ['back', labelled('back|rear')],
];

/**
 * G-024 (assumptions EZD-626): the side and back clearances (inches) in the typed "Listed clearances" text. A number
 * after "side" or "sides" is the side clearance, one after "back" or "rear" the back. With neither word, the first
 * number in the text is taken for both. A number may stand before its word ("1 in. sides"). Text with no number gives null for both (nothing to measure).
 */
export function readListedClearances(text: string): ListedClearances {
  const out: ListedClearances = { side: null, back: null };
  let found = false;
  for (const [key, patterns] of LABELLED) {
    for (const re of patterns) {
      const m = re.exec(text);
      if (m === null) continue;
      out[key] = Number(m[1]);
      found = true;
      break;
    }
  }
  if (found) return out;
  const first = new RegExp(NUMBER).exec(text);
  if (first === null) return out;
  const n = Number(first[1]);
  return { side: n, back: n };
}
