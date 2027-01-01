// EZD-238 Build step 8 (vault/plans/EZD-238.md section 1 Decided table; 09h; Q-0507; Q-0508; Q-0574; Q-0575):
// one floor of the model document as a list of drawing items in model inches, y up, for the PDF writer and DXF out.
// EZD-205a Build step 13 (vault/plans/EZD-205a.md section 1, Decided "Label"; Q-0568; Q-0570; Q-0576 (a)): one
// NAME \u00b7 N SF label per room, after the dimension items.
// EZD-204b Build step 5 (vault/plans/EZD-204b.md section 1, Decided "Door symbol", "Flagged opening", "Frame";
// Q-0642 rows 2-3; Q-0641 row 1; Q-0630 row 27): each door drawn from its own hand and swing; an opening off every
// wall drawn where it stands on the `flagged` layer.
// EZD-211a: door symbol from G/openings/door-symbol.ts.
// EZD-235 Build step 5 (vault/plans/EZD-235.md Decided "D-Label"; 11 rule 2): the room label's area can be given through `options`.
// EZD-234 Build (S03 Fixtures; mockup S03Plan REF box; Q-0705 boards wait): a fixture is its kind's plan symbol
// (EZD-422, fixtures/fixture-symbol.ts), both in their status layer as 'beyond'.
// EZD-2043 (Q-0920; AC-EZD-2043-1, -2): a utility point is its kind's symbol (fixtures/utility-symbol.ts), a circle
// UTILITY_MARK_IN across, at the annotation scale `options.annotation` gives. `utilityMark` stays the plumbing
// locations' diamond (EZD-729).
// EZD-227 Build (AC-EZD-227-1; vault/build/assumptions.md EZD-227): blocking is its outline behind the face on its
// side with both diagonals, 'beyond', in its status layer; on the `flagged` layer when it is on no wall.
// EZD-226 Build (AC-EZD-226-1): a tile shower draws through fixtures/tile-shower-drawing.ts, with the fixtures.
// EZD-229 (AC-EZD-229-1, -2; 11 Budgets; EZD-120c B11): `options.extraItems` adds items after the fixtures. The plan
// passes the existing details and the floor transitions there from a lazy module (app/src/lazy/room-fields), so their
// code is not in the editor's first download.
// EZD-215 (AC-EZD-215-3; S03:154 "flagged with 'Engineer required'"; Q-0708): an engineer note whose letter is not on
// file is the wall's line at the time, 'hidden', with a triangle ENGINEER_MARK_IN a side at its middle, on the
// `flagged` layer; once the letter is on file it draws nothing.
// EZD-733 (phase-07 EZD-733 "visible cuts on the plan"; AC-EZD-733-1; vault/build/assumptions.md EZD-733): a floor
// tile layout draws one hatch over its room, the outline of every piece (cut pieces are the ones the room's edge
// trims), 'beyond', in the layout's status layer; a layout whose room is gone is omitted as host_not_found.
// EZD-216 (S03 rail Dimension, Text; 03 Q-0667; 09-calculations Q-0664): stored dimensions draw on `dimensions` from
// what they measure now (dimensions/measure.ts), notes on their status layer, at the paper size `options.annotation`
// gives; both after the flagged items.
// EZD-232: stored revision clouds draw on `dimensions` with the stored dimensions and notes (revision-cloud.ts).
// EZD-811: stored detail callouts are drawn through `options.extraItems` (detail/callout-drawing.ts), so their code is
// not in the editor's first download.
// EZD-662 (11 Budgets; EZD-120c B11): so are valves (fixtures/valve-drawing.ts valvePlanItems): the plan's lazy details,
// the floor plan and the plumbing sheets pass them.
// EZD-3085 (spec "Working plan" "Stacked symbols are offset with leaders, the same as on sheets"; "Every sheet
// carries"; AC-EZD-3085-1 to -4): with `options.stackSymbols`, the level's wall-hosted devices it accepts are spaced
// 10" apart (stacked-drawing.ts): the objects passed to `extraItems` carry each moved device at its drawn offset, a
// leader from its true place follows the extra items, and the list names the moved devices (`stackedSymbols`). The
// document's objects are not changed.
import { hasLevel } from '../schema';
import type { DoorHand, DoorSwing, ModelDocument, ModelObject, Point } from '../schema';
import { tileLayoutPieces, type TileLayoutObject } from '../tile/hosts';
import { doorSymbolInFrame } from '../openings/door-symbol';
import { isVerticalLine } from '../openings/line-ends';
import { coordsEqual, pointsEqual } from '../tolerance';
import type { FixtureObject, UtilityPointObject } from '../fixtures/fixtures';
import { fixtureSymbolItems } from '../fixtures/fixture-symbol';
import { UTILITY_MARK_IN, utilitySymbolItems } from '../fixtures/utility-symbol';
import { tileShowerItems } from '../fixtures/tile-shower-drawing';
import type { TileShowerObject } from '../fixtures/tile-shower';
import { poolItems, type PoolObject } from '../fixtures/pool-drawing';
import { stairItems, type StairObject } from '../fixtures/stair-drawing';
import { guardItems, type GuardObject } from '../fixtures/guard-drawing';
import { rampItems, type RampObject } from '../fixtures/ramp-drawing';
import { loftItems, type LoftObject } from '../fixtures/loft-drawing';
import { skylightItems, type SkylightObject } from './skylight-drawing';
import { fireplaceItems, type FireplaceObject } from '../fireplaces/fireplace-symbol';
import { blockingOutline, type BlockingObject } from '../fixtures/blocking';
import { wallFaceOffsets } from '../walls/wall';
import { engineerRequired } from '../rules/bearing';
import { cornerConflicts } from '../cabinets/zones';
import { formatRoomAreaLabel, interiorPoint, roomAreaTenthsSqFt } from '../rooms/area';
import type { RoomObject } from '../rooms/sync';
import { hatchSegments } from './hatch';
import { DRAWING_FONTS, measureTextPt, ROOM_LABEL_LETTER_SPACING_EM } from './text';
import {
  type DimensionInput,
  type DrawingItem,
  type DrawingList,
  type DrawingView,
  type OmittedObject,
  type Segment,
} from './types';
import { add } from '../vec';
import { roomInsideBox, wallsOuterBox } from '../dimensions/auto';
import { dimensionItems, SHEET_ANNOTATION_SCALE, textItems, type AnnotationScale, type TextObject } from '../dimensions/items';
import { measureDimension, type Box, type DimensionObject } from '../dimensions/measure';
import { revisionCloudItems, type RevisionCloudObject } from './revision-cloud';
import { stackWallSymbols } from './stacked-drawing';

type WallObject = Extract<ModelObject, { type: 'wall' }>;
type OpeningObject = Extract<ModelObject, { type: 'opening' }>;
type Reason = OmittedObject['reason'];

// A wall's frame: d = unit start->end, n = left normal, faces at n*oL (left) and n*oR (right).
type Frame = {
  start: Point;
  d: Point;
  n: Point;
  length: number;
  oL: number;
  oR: number;
  gaps: [number, number][];
  vertical: boolean;
};

const at = (f: Frame, s: number, o: number): Point => add(add(f.start, f.d, s), f.n, o);

function unit(from: Point, to: Point): { d: Point; n: Point; length: number } {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  return { d, n: { x: -d.y, y: d.x }, length };
}

const degrees = (v: Point): number => (Math.atan2(v.y, v.x) * 180) / Math.PI;

function doorItems(
  base: { layer: DrawingItem['layer']; objectId: string },
  f: Frame,
  sc: number,
  w: number,
  hand: DoorHand,
  swing: DoorSwing,
): DrawingItem[] {
  const { hinge, leafEnd, radius, startAngle, endAngle } = doorSymbolInFrame(f, sc, w, hand, swing);
  return [
    { ...base, kind: 'line', role: 'cut', from: hinge, to: leafEnd },
    {
      ...base,
      kind: 'arc',
      role: 'hidden',
      center: hinge,
      radius,
      startAngle,
      endAngle,
    },
  ];
}

const faceOffsets = wallFaceOffsets;

// [0, L] minus the merged gaps, dropping pieces whose ends are equal at 1/64".
function pieces(f: Frame): [number, number][] {
  const sorted = [...f.gaps].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [lo, hi] of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && lo <= last[1]) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  const out: [number, number][] = [];
  let s0 = 0;
  for (const [lo, hi] of merged) {
    out.push([s0, lo]);
    s0 = hi;
  }
  out.push([s0, f.length]);
  return out.filter(([a, b]) => !coordsEqual(a, b));
}

export type DrawingListOptions = {
  // EZD-3026: the room label's area in square feet to one decimal (rooms/area.ts roomAreaTenthsSqFt by default).
  roomAreaSqFt?: (room: RoomObject) => number;
  // EZD-229: more items for the objects of the level (the level's objects, the level id, the dimension text size).
  extraItems?: (objects: readonly ModelObject[], level: string, textPt: number) => DrawingItem[];
  // EZD-216: the paper-size text of stored dimensions and notes (dimensions/items.ts; a sheet's by default), and the
  // auto dimensions' boxes, which the plan reads through its derived cache (09-calculations Q-0664).
  annotation?: AnnotationScale;
  roomBox?: (roomId: string) => Box | null;
  floorBox?: (level: string) => Box | null;
  // EZD-3085: which of the level's wall-hosted devices are shown, so they are stacked together; absent, none is.
  stackSymbols?: (object: ModelObject) => boolean;
};

export function buildDrawingList(
  document: ModelDocument,
  view: DrawingView,
  dimensions: readonly DimensionInput[] = [],
  options: DrawingListOptions = {},
): DrawingList {
  // EZD-1903 (AC-EZD-1903-2): the view and the dimensions are built by the app, typed as DrawingView and
  // DimensionInput, so they are not run through zod on every call. drawingViewSchema and dimensionInputSchema stay
  // for input from outside the app.
  const v = view;
  const dims = dimensions;
  const level = v.level.toLowerCase();

  const floorObjects = document.objects.filter(
    (o) => hasLevel(o) && o.data.level.toLowerCase() === level,
  );
  const stackShown = options.stackSymbols;
  const stacked = stackShown === undefined ? null : stackWallSymbols(floorObjects, stackShown);
  const onFloor = stacked === null ? floorObjects : stacked.objects;
  const walls = onFloor.filter((o): o is WallObject => o.type === 'wall');
  const openings = onFloor.filter((o): o is OpeningObject => o.type === 'opening');
  const rooms = onFloor.filter((o) => o.type === 'room');
  const reasons = new Map<string, Reason>();

  const frames = new Map<string, Frame>();
  const wallFrames: [WallObject, Frame][] = [];
  for (const w of walls) {
    const { start, end } = w.data.geometry;
    if (pointsEqual(start, end)) {
      reasons.set(w.id, 'zero_length');
      continue;
    }
    const f: Frame = {
      start,
      ...unit(start, end),
      ...faceOffsets(w),
      gaps: [],
      vertical: isVerticalLine(w.data.geometry),
    };
    frames.set(w.id.toLowerCase(), f);
    wallFrames.push([w, f]);
  }

  const placed: [OpeningObject, Frame, number][] = [];
  const flaggedOpenings: OpeningObject[] = [];
  for (const o of openings) {
    const host = o.data.geometry.hostWallId;
    if (host === null) {
      flaggedOpenings.push(o);
      continue;
    }
    const f = frames.get(host.toLowerCase());
    if (f === undefined) {
      reasons.set(o.id, 'host_not_found');
      continue;
    }
    const c = o.data.geometry.center;
    const sc = (c.x - f.start.x) * f.d.x + (c.y - f.start.y) * f.d.y;
    const half = o.data.attributes.width / 2;
    const lo = Math.max(0, sc - half);
    const hi = Math.min(f.length, sc + half);
    if (lo > hi || coordsEqual(lo, hi)) {
      reasons.set(o.id, 'not_on_wall');
      continue;
    }
    f.gaps.push([lo, hi]);
    placed.push([o, f, sc]);
  }

  const roomFills: DrawingItem[] = [];
  const roomHatches: DrawingItem[] = [];
  for (const r of rooms) {
    const boundary = r.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y }));
    roomFills.push({ kind: 'fill', layer: 'rooms', objectId: r.id, points: boundary });
    if (v.roomHatch !== null) {
      roomHatches.push({
        kind: 'hatch',
        role: 'beyond',
        layer: 'rooms',
        objectId: r.id,
        boundary,
        segments: hatchSegments(boundary, v.roomHatch.angleDeg, v.roomHatch.spacingIn),
      });
    }
  }

  for (const o of onFloor) {
    if (o.type !== 'tile_layout') continue;
    const host = o.data.geometry.host;
    if (host.kind !== 'floor') continue;
    const t = o as TileLayoutObject;
    const room = rooms.find((r) => r.id.toLowerCase() === host.roomId.toLowerCase());
    const tiles = room === undefined ? null : tileLayoutPieces(t, [room]);
    if (room === undefined || tiles === null) {
      reasons.set(t.id, 'host_not_found');
      continue;
    }
    const segments = tiles.pieces.flatMap((piece) =>
      piece.points.map((from, i) => ({ from, to: piece.points[(i + 1) % piece.points.length]! })),
    );
    roomHatches.push({
      kind: 'hatch',
      role: 'beyond',
      layer: t.data.status,
      objectId: t.id,
      boundary: room.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y })),
      segments,
    });
  }

  const wallFills: DrawingItem[] = [];
  const wallLines: DrawingItem[] = [];
  // EZD-652 (AC-EZD-652-4; phase-57 EZD-652 "the wall or window drawn with a square grid hatch at 8 in."): a glass
  // block wall (a Glass block layer) and a glass block window, hatched over the wall fill: a joint across the wall
  // every 8 in. from its start (the wall is one unit thick, so no joint runs along it). Drawn from the frame and kept
  // short: this file is in the editor's first load (CLAUDE.md rule 11).
  const quad = (f: Frame, s0: number, s1: number): Point[] => [
    at(f, s0, f.oR),
    at(f, s1, f.oR),
    at(f, s1, f.oL),
    at(f, s0, f.oL),
  ];
  const glassBlockHatch = (base: { layer: DrawingItem['layer']; objectId: string }, f: Frame, s0: number, s1: number) => {
    const segments: Segment[] = [];
    for (let s = 8 * Math.floor(s0 / 8 + 1); s < s1 - 1e-6; s += 8)
      segments.push({ from: at(f, s, f.oR), to: at(f, s, f.oL) });
    wallFills.push({ ...base, kind: 'hatch', role: 'beyond', boundary: quad(f, s0, s1), segments });
  };
  for (const [w, f] of wallFrames) {
    const base = { layer: w.data.status, objectId: w.id };
    const glass = w.data.attributes.layers.some((l) => l.material === 'glass_block');
    const line = (from: Point, to: Point): DrawingItem => ({
      ...base,
      kind: 'line',
      role: 'cut',
      from,
      to,
    });
    for (const [s0, s1] of pieces(f)) {
      wallFills.push({
        ...base,
        kind: 'fill',
        points: quad(f, s0, s1),
      });
      if (glass) glassBlockHatch(base, f, s0, s1);
      wallLines.push(line(at(f, s0, f.oL), at(f, s1, f.oL)));
      wallLines.push(line(at(f, s0, f.oR), at(f, s1, f.oR)));
      if (s0 > 0) wallLines.push(line(at(f, s0, f.oR), at(f, s0, f.oL)));
      if (s1 < f.length) wallLines.push(line(at(f, s1, f.oR), at(f, s1, f.oL)));
    }
  }

  const symbols: DrawingItem[] = [];
  for (const [o, f, sc] of placed) {
    const base = { layer: o.data.status, objectId: o.id };
    const w = o.data.attributes.width;
    const a = o.data.attributes;
    if (a.kind === 'door') {
      // EZD-204b door symbol: hinge end from hand, leaf side from swing.
      symbols.push(...doorItems(base, f, sc, w, a.hand!, a.swing!));
    } else if (a.kind === 'cased_opening') {
      // EZD-3005 (2.5D build spec "Model data > Opening"): a cased opening is the wall gap alone: no leaf, no arc.
      continue;
    } else {
      if (a.infill === 'glass_block') glassBlockHatch(base, f, sc - w / 2, sc + w / 2);
      // EZD-650 (AC-EZD-650-1; vault/build/assumptions/EZD-650.md Settled "Garage door symbol"): a garage door is the
      // wall gap and one dashed line 3 in. inside the inside face, no swing. The wall line is the inside face and the
      // thickness lies away from the inside, so a wall thick to its left (oR = 0) has the line at -3; a centered wall
      // takes its left face.
      const g = a.kind === 'garage_door';
      for (const off of g ? [f.oR === 0 && f.oL > 0 ? -3 : f.oL + 3] : [f.oL, f.oR, (f.oL + f.oR) / 2]) {
        symbols.push({
          ...base,
          kind: 'line',
          role: g ? 'hidden' : 'beyond',
          from: at(f, sc - w / 2, off),
          to: at(f, sc + w / 2, off),
        });
      }
    }
  }

  const flaggedItems: DrawingItem[] = [];
  for (const o of flaggedOpenings) {
    const base = { layer: 'flagged' as const, objectId: o.id };
    const a = o.data.attributes;
    const w = a.width;
    const d = o.data.geometry.axis ?? { x: 1, y: 0 };
    const center = o.data.geometry.center;
    const from = add(center, d, -w / 2);
    const to = add(center, d, w / 2);
    const f: Frame = {
      start: center,
      d,
      n: { x: -d.y, y: d.x },
      length: w,
      oL: 0,
      oR: 0,
      gaps: [],
      vertical: isVerticalLine({ start: from, end: to }),
    };
    flaggedItems.push({ ...base, kind: 'line', role: 'cut', from, to });
    if (a.kind === 'door') flaggedItems.push(...doorItems(base, f, 0, w, a.hand!, a.swing!));
  }

  for (const o of onFloor) {
    if (o.type !== 'engineer_note' || !engineerRequired(o.data)) continue;
    const base = { layer: 'flagged' as const, objectId: o.id };
    const { start, end } = o.data.geometry;
    if (!pointsEqual(start, end))
      flaggedItems.push({ ...base, kind: 'line', role: 'hidden', from: start, to: end });
    const t = engineerMark(engineerMarkCenter(o.data.geometry));
    for (let i = 0; i < 3; i++)
      flaggedItems.push({ ...base, kind: 'line', role: 'cut', from: t[i]!, to: t[(i + 1) % 3]! });
  }

  const dimItems: DrawingItem[] = [];
  const dimOmitted: OmittedObject[] = [];
  const font = DRAWING_FONTS['dm-mono-400'];
  for (const m of dims) {
    if (m.level.toLowerCase() !== level) continue;
    if (pointsEqual(m.from, m.to)) {
      dimOmitted.push({ id: m.id, reason: 'zero_length' });
      continue;
    }
    const { d, n } = unit(m.from, m.to);
    const from = add(m.from, n, m.offset);
    const to = add(m.to, n, m.offset);
    let rotationDeg = degrees(d);
    if (rotationDeg <= -90) rotationDeg += 180;
    else if (rotationDeg > 90) rotationDeg -= 180;
    dimItems.push({
      kind: 'line',
      role: 'dimension',
      layer: 'dimensions',
      objectId: m.id,
      from,
      to,
    });
    dimItems.push({
      kind: 'text',
      layer: 'dimensions',
      objectId: m.id,
      text: m.text,
      font: 'dm-mono-400',
      sizePt: v.dimensionTextPt,
      widthPt: measureTextPt(font, m.text, v.dimensionTextPt),
      at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      rotationDeg,
      align: 'center',
    });
  }

  // EZD-216: stored dimensions (on `dimensions`) and notes (on their status layer); a dimension that measures
  // nothing (two equal points, a wall gone, parallel walls) is omitted as zero_length.
  const annotation = options.annotation ?? SHEET_ANNOTATION_SCALE;
  const wallById = new Map(walls.map((w) => [w.id.toLowerCase(), w]));
  const roomById = new Map(rooms.map((r) => [r.id.toLowerCase(), r as RoomObject]));
  const lookup = {
    wall: (id: string) => wallById.get(id.toLowerCase()) ?? null,
    roomBox: (id: string) => {
      if (options.roomBox) return options.roomBox(id);
      const r = roomById.get(id.toLowerCase());
      return r === undefined ? null : roomInsideBox(r);
    },
    floorBox: (lvl: string) => (options.floorBox ? options.floorBox(lvl) : wallsOuterBox(walls)),
  };
  for (const o of onFloor) {
    if (o.type === 'dimension') {
      const m = measureDimension(o.data, lookup);
      if (m === null) dimOmitted.push({ id: o.id, reason: 'zero_length' });
      else dimItems.push(...dimensionItems(o as DimensionObject, m, annotation));
    } else if (o.type === 'text') {
      dimItems.push(...textItems(o as TextObject, annotation));
    } else if (o.type === 'revision_cloud') {
      // EZD-232: a revision cloud and its delta tag, on `dimensions` (revision-cloud.ts).
      dimItems.push(...revisionCloudItems(o as RevisionCloudObject, annotation));
    }
  }

  const labelItems: DrawingItem[] = [];
  const labelFont = DRAWING_FONTS['instrument-sans-600'];
  for (const r of rooms) {
    const boundary = r.data.geometry.boundary;
    const text = formatRoomAreaLabel(
      r.data.attributes.name,
      options.roomAreaSqFt?.(r) ?? roomAreaTenthsSqFt(boundary),
    );
    const sizePt = v.roomLabelPt;
    const letterSpacingPt = sizePt * ROOM_LABEL_LETTER_SPACING_EM;
    labelItems.push({
      kind: 'text',
      layer: 'rooms',
      objectId: r.id,
      text,
      font: 'instrument-sans-600',
      sizePt,
      letterSpacingPt,
      widthPt: measureTextPt(labelFont, text, sizePt) + letterSpacingPt * ([...text].length - 1),
      at: interiorPoint(boundary),
      rotationDeg: 0,
      align: 'center',
    });
  }

  const fixtureItems: DrawingItem[] = [];
  for (const o of onFloor) {
    if (o.type === 'tile_shower') {
      fixtureItems.push(...tileShowerItems(o as TileShowerObject));
      continue;
    }
    // EZD-659: a pool or spa, its inside wall, coping, water hatch and label, on its status layer.
    if (o.type === 'pool') {
      fixtureItems.push(...poolItems(o as PoolObject, v.dimensionTextPt));
      continue;
    }
    // EZD-645 (AC-EZD-645-1): a stair, its outline, nosings, handrails, walkline arrow and UP, on its status layer.
    if (o.type === 'stair') {
      fixtureItems.push(...stairItems(o as StairObject, v.dimensionTextPt));
      continue;
    }
    // EZD-647 (AC-EZD-647-1, -2, -3): a guard (its line and ticks), a ramp (its outline, arrow and 1:N) and a loft
    // (its dashed outline and LOFT with its area), each on its status layer.
    if (o.type === 'guard') {
      fixtureItems.push(...guardItems(o as GuardObject));
      continue;
    }
    if (o.type === 'ramp') {
      fixtureItems.push(...rampItems(o as RampObject, v.dimensionTextPt));
      continue;
    }
    if (o.type === 'loft') {
      fixtureItems.push(...loftItems(o as LoftObject, v.dimensionTextPt));
      continue;
    }
    // EZD-649 (AC-EZD-649-1): a skylight or tubular skylight, its dashed outline and both diagonals, on its status
    // layer; the RCP keeps the same items (app editor/ceiling/rcp-list.ts).
    if (o.type === 'skylight') {
      fixtureItems.push(...skylightItems(o as SkylightObject));
      continue;
    }
    // EZD-653 (AC-EZD-653-1): a fireplace, its hatched masonry, opening line, dashed hearth extension and chimney, on
    // its status layer.
    if (o.type === 'fireplace') {
      fixtureItems.push(...fireplaceItems(o as FireplaceObject));
      continue;
    }
    if (o.type === 'blocking') {
      const b = o as BlockingObject;
      const hostId = b.data.geometry.hostWallId;
      const host =
        hostId === null
          ? null
          : (walls.find((w) => w.id.toLowerCase() === hostId.toLowerCase()) ?? null);
      const ring = blockingOutline(b, host);
      if (ring === null) {
        reasons.set(b.id, 'host_not_found');
        continue;
      }
      const layer = hostId === null ? ('flagged' as const) : b.data.status;
      const edge = (from: Point, to: Point): DrawingItem => ({
        layer,
        objectId: b.id,
        kind: 'line',
        role: 'beyond',
        from,
        to,
      });
      for (let i = 0; i < 4; i++) fixtureItems.push(edge(ring[i]!, ring[(i + 1) % 4]!));
      fixtureItems.push(edge(ring[0], ring[2]), edge(ring[1], ring[3]));
      continue;
    }
    if (o.type === 'fixture') {
      fixtureItems.push(...fixtureSymbolItems(o as FixtureObject, v.dimensionTextPt));
      continue;
    }
    if (o.type === 'utility_point')
      fixtureItems.push(...utilitySymbolItems(o as UtilityPointObject, annotation));
  }

  if (options.extraItems)
    fixtureItems.push(...options.extraItems(onFloor, level, v.dimensionTextPt));
  if (stacked !== null) fixtureItems.push(...stacked.leaders);

  const omitted: OmittedObject[] = onFloor.flatMap((o) => {
    const reason = reasons.get(o.id);
    return reason === undefined ? [] : [{ id: o.id, reason }];
  });

  return {
    level: v.level,
    items: [
      ...roomFills,
      ...roomHatches,
      ...wallFills,
      ...wallLines,
      ...symbols,
      ...fixtureItems,
      ...flaggedItems,
      ...dimItems,
      ...labelItems,
    ],
    omitted: [...omitted, ...dimOmitted],
    ...(stacked === null || stacked.moved.length === 0 ? {} : { stackedSymbols: stacked.moved }),
  };
}

export { UTILITY_MARK_IN };

// The diamond drawn for a plumbing location (EZD-729): right, top, left, bottom corners.
export function utilityMark(p: Point): [Point, Point, Point, Point] {
  const h = UTILITY_MARK_IN / 2;
  return [
    { x: p.x + h, y: p.y },
    { x: p.x, y: p.y + h },
    { x: p.x - h, y: p.y },
    { x: p.x, y: p.y - h },
  ];
}

// EZD-215: the engineer note's triangle, its side in model inches (a 1'-0" mark, as UTILITY_MARK_IN is 6").
export const ENGINEER_MARK_IN = 12;

export const engineerMarkCenter = (line: { start: Point; end: Point }): Point => ({
  x: (line.start.x + line.end.x) / 2,
  y: (line.start.y + line.end.y) / 2,
});

// The triangle's corners, point up, centred on `c` (its centroid): bottom left, bottom right, top.
export function engineerMark(c: Point): [Point, Point, Point] {
  const h = (ENGINEER_MARK_IN * Math.sqrt(3)) / 2;
  const half = ENGINEER_MARK_IN / 2;
  return [
    { x: c.x - half, y: c.y - h / 3 },
    { x: c.x + half, y: c.y - h / 3 },
    { x: c.x, y: c.y + (2 * h) / 3 },
  ];
}

// EZD-3021 (2.5D build spec "Cabinet placement on a wall", last bullet; AC-EZD-3021-3; vault/build/assumptions/
// EZD-3021.md): the working plan's flag for corner conflicts (cabinets/zones.ts cornerConflicts), drawn as the plan's
// other warnings are: the engineer note's triangle (engineerMark), 'cut', on the `flagged` layer, centred on the corner.
// One marker per corner however many pairs meet there. Its objectId is CORNER_CONFLICT_MARKER_PREFIX and the pairs'
// ids, so it is no model object: no tool selects or edits it, and a sheet (which reads layers from objects) never
// receives it, as only the working plan's list adds it (app/src/editor/plan/batches.ts).
export const CORNER_CONFLICT_MARKER_PREFIX = 'corner-conflict:';

export function cornerConflictMarkerItems(
  objects: readonly ModelObject[],
  level: string,
): DrawingItem[] {
  const byCorner = new Map<string, { corner: Point; ids: string[] }>();
  for (const c of cornerConflicts(objects, level)) {
    const k = `${c.corner.x},${c.corner.y}`;
    const entry = byCorner.get(k);
    if (entry === undefined) byCorner.set(k, { corner: c.corner, ids: [c.a, c.b] });
    else entry.ids.push(c.a, c.b);
  }
  const items: DrawingItem[] = [];
  for (const { corner, ids } of byCorner.values()) {
    const objectId = `${CORNER_CONFLICT_MARKER_PREFIX}${[...new Set(ids)].join(',')}`;
    const t = engineerMark(corner);
    for (let i = 0; i < 3; i++)
      items.push({
        layer: 'flagged',
        objectId,
        kind: 'line',
        role: 'cut',
        from: t[i]!,
        to: t[(i + 1) % 3]!,
      });
  }
  return items;
}
