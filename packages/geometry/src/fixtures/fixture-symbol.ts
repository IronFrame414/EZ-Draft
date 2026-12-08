// EZD-422 Build (AC-EZD-422-1, -2; Q-0705 standard drafting marks; S03 Fixtures; Josh 2026-11-17 "the symbols need
// to be unique to each item"; vault/build/assumptions.md EZD-422): the plan symbol of each fixture kind, drawn inside
// its own width and depth and turned with its axis, so the front is always the side the Front faces. All lines are
// 'beyond' in the fixture's status layer, as the outline was before. Proportions are fractions of the width (W) and
// depth (D) so a symbol keeps its look at any size. Pure.
import type { DrawingItem } from '../drawing/types';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { Point } from '../schema';
import type { FixtureKind } from '../schema/fixture';
import type { FixtureObject } from './fixtures';

// Segments per full turn of an oval or a rounded corner's quarter (ovals have no drawing item of their own).
export const OVAL_SEGMENTS = 32;
export const CORNER_SEGMENTS = 4;
// The drain circle's diameter in a tub, prefab shower or sink bowl (a tile shower's center drain mark is 4").
export const FIXTURE_DRAIN_MARK_IN = 3;
// The hood's dashed outline: dash and gap lengths in model inches.
export const HOOD_DASH_IN = 3;
export const HOOD_GAP_IN = 2;

// The standard letters drawn in an appliance's outline.
export const FIXTURE_LETTERS: Partial<Record<FixtureKind, string>> = {
  refrigerator: 'REF',
  dishwasher: 'DW',
  disposal: 'GD',
  washer: 'W',
  dryer: 'D',
  water_heater: 'WH',
  // EZD-2044 (Q-0921, Q-0920 lettered-circle style): the shower head and the shower handle (valve).
  shower_head: 'SH',
  shower_handle: 'V',
  // EZD-644 (phase-57 EZD-661 "FD"): the floor drain's letters, drawn over its cross grate (EZD-661).
  floor_drain: 'FD',
  // EZD-665 (Q-0791; assumptions EZD-666 wording row "plan letters MW, WO"). EZD-666: an Over the range or Built-in
  // microwave's outline is dashed (MICROWAVE_ABOVE_MOUNTS).
  microwave: 'MW',
  wall_oven: 'WO',
};

// EZD-666 (Q-0791; vault/build/assumptions/EZD-666.md Settled "Plan symbol"): the microwave mounts above the cut,
// whose outline is dashed as the hood's. A Countertop or Drawer microwave, or one with no mount given, is solid.
export const MICROWAVE_ABOVE_MOUNTS: readonly string[] = ['over_range', 'built_in'];

// u runs along the width (+ is along `axis`), v along the depth (+ is the back, - the front), both from the center.
type Local = { u: number; v: number };

export function fixtureSymbolItems(o: FixtureObject, textPt: number): DrawingItem[] {
  const { center: c, axis: a } = o.data.geometry;
  const { kind, width: W, depth: D } = o.data.attributes;
  const hw = W / 2;
  const hd = D / 2;
  const n = { x: -a.y, y: a.x };
  const at = (p: Local): Point => ({ x: c.x + a.x * p.u + n.x * p.v, y: c.y + a.y * p.u + n.y * p.v });
  const base = { layer: o.data.status, objectId: o.id } as const;
  const items: DrawingItem[] = [];

  const line = (p: Local, q: Local) =>
    items.push({ ...base, kind: 'line', role: 'beyond', from: at(p), to: at(q) });
  // A closed run through `pts`, each side drawn by `draw` (a plain line, or the hood's dashes).
  const ring = (pts: readonly Local[], draw: (p: Local, q: Local) => void = line) => {
    for (let i = 0; i < pts.length; i++) draw(pts[i]!, pts[(i + 1) % pts.length]!);
  };
  const box = (u0: number, v0: number, u1: number, v1: number): Local[] => [
    { u: u0, v: v1 },
    { u: u1, v: v1 },
    { u: u1, v: v0 },
    { u: u0, v: v0 },
  ];
  // The fixture's own outline (fixtures.ts fixtureOutline: the same four corners, in its order).
  const outline = () => ring(box(-hw, -hd, hw, hd));
  const circle = (p: Local, radius: number) =>
    items.push({ ...base, kind: 'arc', role: 'beyond', center: at(p), radius, startAngle: 0, endAngle: 360 });
  const oval = (p: Local, ru: number, rv: number) => {
    const pts: Local[] = [];
    for (let i = 0; i < OVAL_SEGMENTS; i++) {
      const t = (2 * Math.PI * i) / OVAL_SEGMENTS;
      pts.push({ u: p.u + ru * Math.cos(t), v: p.v + rv * Math.sin(t) });
    }
    ring(pts);
  };
  // A rectangle with its corners rounded to radius r, as one closed polyline.
  const rounded = (u0: number, v0: number, u1: number, v1: number, r: number) => {
    const pts: Local[] = [];
    const corners: [number, number, number][] = [
      [u1 - r, v1 - r, 0],
      [u0 + r, v1 - r, 90],
      [u0 + r, v0 + r, 180],
      [u1 - r, v0 + r, 270],
    ];
    for (const [cu, cv, start] of corners)
      for (let i = 0; i <= CORNER_SEGMENTS; i++) {
        const t = ((start + (90 * i) / CORNER_SEGMENTS) * Math.PI) / 180;
        pts.push({ u: cu + r * Math.cos(t), v: cv + r * Math.sin(t) });
      }
    ring(pts);
  };
  const dashed = (p: Local, q: Local) => {
    const len = Math.hypot(q.u - p.u, q.v - p.v);
    const du = (q.u - p.u) / len;
    const dv = (q.v - p.v) / len;
    for (let s = 0; s < len; s += HOOD_DASH_IN + HOOD_GAP_IN) {
      const e = Math.min(s + HOOD_DASH_IN, len);
      line({ u: p.u + du * s, v: p.v + dv * s }, { u: p.u + du * e, v: p.v + dv * e });
    }
  };
  const burners = () => {
    const r = 0.18 * Math.min(W, D);
    // One at each quarter point: back left, back right, front right, front left.
    for (const { u, v } of box(-0.25, -0.25, 0.25, 0.25)) circle({ u: u * W, v: v * D }, r);
  };
  const letters = (text: string) => {
    const font = DRAWING_FONTS['dm-mono-400'];
    // Along the axis, turned so the letters never read upside down.
    let deg = (Math.atan2(a.y, a.x) * 180) / Math.PI;
    if (deg > 90) deg -= 180;
    if (deg <= -90) deg += 180;
    items.push({
      ...base,
      kind: 'text',
      text,
      font: 'dm-mono-400',
      sizePt: textPt,
      widthPt: measureTextPt(font, text, textPt),
      at: { x: c.x, y: c.y },
      rotationDeg: deg === 0 ? 0 : deg,
      align: 'center',
    });
  };
  const drain = FIXTURE_DRAIN_MARK_IN / 2;

  switch (kind) {
    case 'toilet': {
      // Tank: the back 30% of the depth, full width. Bowl: an oval filling the front 70%, 80% of the width.
      const tankFront = hd - 0.3 * D;
      ring(box(-hw, tankFront, hw, hd));
      oval({ u: 0, v: (tankFront - hd) / 2 }, 0.4 * W, (tankFront + hd) / 2);
      break;
    }
    case 'lavatory':
      outline();
      oval({ u: 0, v: 0 }, 0.35 * W, 0.3 * D);
      break;
    case 'tub': {
      // Inner basin inset 10% of the smaller side, corners rounded; the drain at the -u end.
      const m = 0.1 * Math.min(W, D);
      const r = 0.25 * (Math.min(W, D) - 2 * m);
      outline();
      rounded(-hw + m, -hd + m, hw - m, hd - m, r);
      circle({ u: -hw + m + r, v: 0 }, drain);
      break;
    }
    case 'shower_prefab': {
      // The pan's lip inset 6% of the smaller side, its two diagonals, and the center drain.
      const m = 0.06 * Math.min(W, D);
      outline();
      ring(box(-hw + m, -hd + m, hw - m, hd - m));
      line({ u: -hw + m, v: hd - m }, { u: hw - m, v: -hd + m });
      line({ u: hw - m, v: hd - m }, { u: -hw + m, v: -hd + m });
      circle({ u: 0, v: 0 }, drain);
      break;
    }
    case 'sink': {
      // EZD-2045 (Q-0922): one bowl, the back 20% of the depth left as the deck for the faucet, and one drain on the
      // center line (where the plumbing drain sits, EZD-729).
      const v0 = -hd + 0.1 * D;
      const v1 = hd - 0.2 * D;
      const side = hw - 0.06 * W;
      outline();
      ring(box(-side, v0, side, v1));
      circle({ u: 0, v: (v0 + v1) / 2 }, drain);
      break;
    }
    case 'range':
      outline();
    // falls through
    case 'cooktop':
      // A cooktop is set in the countertop, which draws around it: the burners only.
      burners();
      break;
    case 'hood':
      ring(box(-hw, -hd, hw, hd), dashed);
      break;
    case 'water_heater':
    case 'shower_head':
    case 'shower_handle':
      // EZD-2044: a circle filling the smaller side with its letters inside, as the utility points (Q-0920).
      circle({ u: 0, v: 0 }, Math.min(W, D) / 2);
      letters(FIXTURE_LETTERS[kind]!);
      break;
    case 'floor_drain':
      // EZD-661 (phase-57 EZD-661 "a 6 in. square with a cross grate and FD"; AC-EZD-661-3): its grate, a cross from
      // the middle of each side to the middle of the opposite one, then the square and FD as the lettered appliances.
      line({ u: -hw, v: 0 }, { u: hw, v: 0 });
      line({ u: 0, v: -hd }, { u: 0, v: hd });
    // falls through
    case 'refrigerator':
    case 'dishwasher':
    case 'disposal':
    case 'washer':
    case 'dryer':
    case 'wall_oven':
      outline();
      letters(FIXTURE_LETTERS[kind]!);
      break;
    case 'microwave':
      // EZD-666: dashed when mounted above (over the range or built in), solid on the counter or in a drawer.
      if (MICROWAVE_ABOVE_MOUNTS.includes(o.data.attributes.mount ?? '')) ring(box(-hw, -hd, hw, hd), dashed);
      else outline();
      letters(FIXTURE_LETTERS[kind]!);
      break;
  }
  return items;
}
