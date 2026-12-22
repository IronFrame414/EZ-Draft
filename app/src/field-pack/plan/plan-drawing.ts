// EZD-1405 (S17 Tab: Plan "Dimensioned room plan (A3.0 Proposed by default), elevations, selected finishes, detail
// callouts"; Layers button "Existing, Demo, New, Electrical, Dimensions, Photo pins"; AC-EZD-1405-1, -2;
// vault/build/assumptions/EZD-1405.md Settled rows): what the phone's Plan tab draws, pure, geometry only (the field
// page's first download holds no editor, 3D or lazy code: 11 Budgets, EZD-020). The issue's objects of one floor
// become the plan sheet's drawing list (buildDrawingList, as workers/sheet-job.ts viewportDrawingList draws A3.0) with
// the floor's detail callouts and a mark for each electrical device and panel (a circle and its kind; the E1.0
// symbols and circuits are editor code, vault/build/assumptions/EZD-1405.md Open). Every object is drawn whatever its status, and each item is put in the layer
// the Layers sheet toggles: Electrical for the electrical objects, Dimensions for the dimension layer, else the
// object's status. The detail callouts, room labels and flagged items stay in every view.
// Elevations are EZD-707's (elevationSubjects / elevationDrawingList), a detail is EZD-801's printed drawing
// (detailPrintItems), and the finishes are EZD-1007's catalog finishes plus the typed floor finish and cabinet
// finish names, no prices.
import {
  DETAIL_SCALE_IN_PER_FT,
  SHEET_ANNOTATION_SCALE,
  buildDrawingList,
  closedRegions,
  drawingListBounds,
  parseStoredObject,
  type DetailData,
  type DrawingItem,
  type ModelObject,
  type Point,
  type StoredObject,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { CALLOUT_RADIUS_PAPER_IN, detailCalloutPlanItems, detailPrintItems } from '@ezdraft/geometry/detail';
import { elevationDrawingList, elevationSubjects, elevationTitle } from '@ezdraft/geometry/elevations';
import { marksOf, type Mark } from './marks';

/** The Layers sheet's drawing toggles (Photo pins is EZD-1410's, not a drawing layer). */
export const PLAN_LAYERS = ['existing', 'demo', 'new', 'electrical', 'dimensions'] as const;
export type PlanLayer = (typeof PLAN_LAYERS)[number];
/** Where an item is drawn: one of the toggled layers, or `always` (callouts, room labels, flagged items). */
export type PlanGroup = PlanLayer | 'always';
export type PlanItem = DrawingItem & { group: PlanGroup };

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** A detail bubble on the plan: where to tap and which detail it opens. */
export type PlanCallout = { id: string; detailId: string; at: Point; radius: number; label: string };

export type PlanDrawing = {
  level: string | null;
  items: PlanItem[];
  callouts: PlanCallout[];
  bounds: Box | null;
  rooms: Map<string, Box>;
};

/** The plan sheet's label and dimension text size (workers/sheet-job.ts SHEET_LABEL_PT, 09h). */
export const PLAN_LABEL_PT = 9;
/** Model inches per printed point at the plan's 1/4" scale: text keeps its sheet size against the drawing. */
export const PLAN_IN_PER_PT = SHEET_ANNOTATION_SCALE.modelInPerPt;

const ELECTRICAL = new Set(['device', 'panel', 'circuit']);
const lower = (s: string) => s.toLowerCase();

export function parseObjects(stored: readonly StoredObject[]): ModelObject[] {
  const out: ModelObject[] = [];
  for (const s of stored) {
    const r = parseStoredObject(s);
    if (r.ok) out.push(r.object);
  }
  return out;
}

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};

/** The floor the plan opens on: the room's floor, else the first floor in order. */
export function planLevel(objects: readonly ModelObject[], roomId: string | null): string | null {
  if (roomId !== null) {
    const room = objects.find((o) => o.type === 'room' && lower(o.id) === lower(roomId));
    if (room !== undefined) return levelOf(room);
  }
  const floors = objects
    .filter((o) => o.type === 'floor')
    .sort(
      (a, b) =>
        ((a.data as { order?: number }).order ?? 0) - ((b.data as { order?: number }).order ?? 0),
    );
  if (floors[0] !== undefined) return floors[0].id;
  for (const o of objects) {
    const l = levelOf(o);
    if (l !== null) return l;
  }
  return null;
}

function groupOf(item: DrawingItem, type: string | undefined): PlanGroup {
  if (type === 'detail_callout') return 'always';
  if (type !== undefined && ELECTRICAL.has(type)) return 'electrical';
  if (item.layer === 'dimensions') return 'dimensions';
  if (item.layer === 'existing' || item.layer === 'demo' || item.layer === 'new') return item.layer;
  return 'always';
}

export function planDrawing(objects: readonly ModelObject[], level: string | null): PlanDrawing {
  if (level === null) return { level, items: [], callouts: [], bounds: null, rooms: new Map() };
  const typeOf = new Map(objects.map((o) => [lower(o.id), o.type]));
  const detailData = (id: string) =>
    objects.find((o) => o.type === 'detail' && lower(o.id) === lower(id))?.data;
  const pt = PLAN_LABEL_PT;
  const list = buildDrawingList(
    { objects: [...objects] },
    { level, dimensionTextPt: pt, roomHatch: null, roomLabelPt: pt },
    [],
    {
      extraItems: (onFloor) => [
        ...detailCalloutPlanItems(onFloor, detailData, SHEET_ANNOTATION_SCALE),
        ...electricalMarks(onFloor, pt),
      ],
    },
  );
  const items: PlanItem[] = list.items.map((i) => ({ ...i, group: groupOf(i, typeOf.get(lower(i.objectId))) }));
  const radius = CALLOUT_RADIUS_PAPER_IN * SHEET_ANNOTATION_SCALE.paperPtPerIn * SHEET_ANNOTATION_SCALE.modelInPerPt;
  const callouts: PlanCallout[] = [];
  for (const o of objects) {
    if (o.type !== 'detail_callout' || lower(levelOf(o) ?? '') !== lower(level)) continue;
    if (o.data.attributes.elevation !== undefined) continue;
    const at = o.data.geometry.points[0];
    if (at === undefined) continue;
    const d = detailData(o.data.attributes.detailId) as DetailData | undefined;
    callouts.push({
      id: o.id,
      detailId: o.data.attributes.detailId,
      at,
      radius,
      label: d === undefined ? '' : String(d.number),
    });
  }
  const rooms = new Map<string, Box>();
  for (const o of objects) {
    if (o.type !== 'room' || lower(levelOf(o) ?? '') !== lower(level)) continue;
    const box = pointsBox(o.data.geometry.boundary);
    if (box !== null) rooms.set(o.id, box);
  }
  return { level, items, callouts, bounds: drawingListBounds(list), rooms };
}

/** An electrical device's or panel's mark: a circle ELECTRICAL_MARK_IN across, at its point, with its kind or name. */
export const ELECTRICAL_MARK_IN = 12;

function electricalMarks(onFloor: readonly ModelObject[], pt: number): DrawingItem[] {
  const out: DrawingItem[] = [];
  for (const o of onFloor) {
    if (o.type !== 'device' && o.type !== 'panel') continue;
    // EZD-3013: a device's plan point is worked out from its host (devicePlanPoint); one with none has no mark.
    const at = o.type === 'panel' ? o.data.geometry.point : devicePlanPoint(o, onFloor);
    if (at === null) continue;
    const base = { layer: o.data.status, objectId: o.id } as const;
    out.push({ kind: 'arc', ...base, role: 'beyond', center: at, radius: ELECTRICAL_MARK_IN / 2, startAngle: 0, endAngle: 360 });
    const label = o.type === 'panel' ? o.data.attributes.name : o.data.attributes.kind.replace(/_/g, ' ').toUpperCase();
    const sizePt = pt * 0.6;
    out.push({
      kind: 'text',
      ...base,
      text: label,
      font: 'dm-mono-400',
      sizePt,
      widthPt: label.length * sizePt * 0.6,
      at: { x: at.x, y: at.y - ELECTRICAL_MARK_IN },
      rotationDeg: 0,
      align: 'center',
    });
  }
  return out;
}


export function pointsBox(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** The box a whole drawing fills (a detail or an elevation, fitted to it on the phone); a unit box when empty. */
export function itemsBox(items: readonly DrawingItem[]): Box {
  const points: Point[] = [];
  for (const i of items) {
    if (i.kind === 'line') points.push(i.from, i.to);
    else if (i.kind === 'arc')
      points.push(
        { x: i.center.x - i.radius, y: i.center.y - i.radius },
        { x: i.center.x + i.radius, y: i.center.y + i.radius },
      );
    else if (i.kind === 'fill') points.push(...i.points);
    else if (i.kind === 'hatch') points.push(...i.boundary);
    else points.push(i.at);
  }
  return pointsBox(points) ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 };
}

export function boundsOf(items: readonly DrawingItem[]): Box | null {
  return drawingListBounds({ level: '', items: [...items], omitted: [] });
}

// ---- Detail (AC-EZD-1405-1) ----

// `pieces`: the detail's EZD-813 extrusions whose profile still closes (profile polygon in detail inches, and length),
// shown in the read-only detail view's small orbit viewer (Settled "Detail bubbles").
export type DetailPiece = { id: string; polygon: Point[]; length: number };
export type DetailView = { id: string; number: number; title: string; items: DrawingItem[]; pieces: DetailPiece[] };

// The stored extrusions whose profile still closes, with their polygons (as the editor's viewer shows them:
// editor/details/detail-extrude.ts shownExtrusions, which this file may not import).
function detailPieces(d: DetailData): DetailPiece[] {
  const regions = closedRegions(d.shapes);
  const out: DetailPiece[] = [];
  for (const e of d.extrusions) {
    const polygon = regions.find((r) => r.shapeId === e.profileShapeId)?.polygon;
    if (polygon !== undefined) out.push({ id: e.id, polygon, length: e.length });
  }
  return out;
}

/** A detail as it prints (EZD-801), at its own scale; null when the pack has no such detail. */
export function detailView(objects: readonly ModelObject[], detailId: string): DetailView | null {
  const o = objects.find((x) => x.type === 'detail' && lower(x.id) === lower(detailId));
  if (o === undefined) return null;
  const d = o.data as DetailData;
  const paperPerModelIn = DETAIL_SCALE_IN_PER_FT[d.scale] / 12;
  return {
    id: o.id,
    number: d.number,
    title: d.title,
    items: detailPrintItems(d, paperPerModelIn),
    pieces: detailPieces(d),
  };
}

/** Model inches per printed point for a detail drawn at its own scale. */
export function detailInPerPt(objects: readonly ModelObject[], detailId: string): number {
  const o = objects.find((x) => x.type === 'detail' && lower(x.id) === lower(detailId));
  const scale = o === undefined ? 'nts' : (o.data as DetailData).scale;
  return 1 / (72 * (DETAIL_SCALE_IN_PER_FT[scale] / 12));
}

// ---- Elevations (S17 Tab: Plan "elevations") ----

export type RoomElevation = { key: string; letter: string; title: string; items: DrawingItem[] };

/** Model inches per printed point at the elevations' 1/2" scale (09h). */
export const ELEVATION_IN_PER_PT = 1 / (72 * (0.5 / 12));

// A wall belongs to a room when its middle is within a wall's width of the room's outline box.
const NEAR_IN = 12;

/** The elevations of the room's walls (all the floor's with no room), in sheet order. */
export function roomElevations(
  objects: readonly ModelObject[],
  level: string | null,
  roomId: string | null,
): RoomElevation[] {
  if (level === null) return [];
  const room =
    roomId === null ? undefined : objects.find((o) => o.type === 'room' && lower(o.id) === lower(roomId));
  const box = room?.type === 'room' ? pointsBox(room.data.geometry.boundary) : null;
  const walls = new Map(objects.filter((o) => o.type === 'wall').map((w) => [lower(w.id), w]));
  const out: RoomElevation[] = [];
  for (const s of elevationSubjects(objects, level)) {
    if (box !== null) {
      const w = s.wallId === null ? undefined : walls.get(lower(s.wallId));
      if (w?.type !== 'wall') continue;
      const { start, end } = w.data.geometry;
      const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      const inside =
        mid.x >= box.minX - NEAR_IN &&
        mid.x <= box.maxX + NEAR_IN &&
        mid.y >= box.minY - NEAR_IN &&
        mid.y <= box.maxY + NEAR_IN;
      if (!inside) continue;
    }
    const list = elevationDrawingList(s, objects, { level, titlePt: PLAN_LABEL_PT });
    out.push({ key: `${s.wallId ?? s.runId}|${s.side ?? ''}`, letter: s.letter, title: elevationTitle(s.letter), items: list.items });
  }
  return out;
}

// ---- Finishes (S17 Data shown "Selected finishes (no prices)") ----

/** One finish line: where it is and the finish's name. */
export type FinishLine = { where: 'floor' | 'ceiling' | 'wall' | 'cabinet'; name: string };

/** The room's selected finishes: floor (catalog, else typed), ceiling, its walls' faces and its cabinets. */
export function roomFinishes(
  objects: readonly ModelObject[],
  roomId: string | null,
  names: Readonly<Record<string, string>>,
): FinishLine[] {
  const nameOf = (id: string | null | undefined) =>
    id == null ? null : (names[id] ?? names[lower(id)] ?? null);
  const rooms = objects.filter(
    (o): o is Extract<ModelObject, { type: 'room' }> =>
      o.type === 'room' && (roomId === null || lower(o.id) === lower(roomId)),
  );
  const out: FinishLine[] = [];
  const seen = new Set<string>();
  const add = (where: FinishLine['where'], name: string | null) => {
    if (name === null || name.trim() === '') return;
    const k = `${where}|${name}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ where, name: name.trim() });
  };
  for (const r of rooms) {
    const a = r.data.attributes;
    add('floor', nameOf(a.floorFinishItemId) ?? a.floorFinish);
    add('ceiling', nameOf(a.ceilingFinishItemId));
  }
  const boxes = rooms.map((r) => ({ level: lower(r.data.level), box: pointsBox(r.data.geometry.boundary) }));
  const inRoom = (o: ModelObject, p: Point) =>
    boxes.some(
      (b) =>
        b.box !== null &&
        lower(levelOf(o) ?? '') === b.level &&
        p.x >= b.box.minX - NEAR_IN &&
        p.x <= b.box.maxX + NEAR_IN &&
        p.y >= b.box.minY - NEAR_IN &&
        p.y <= b.box.maxY + NEAR_IN,
    );
  for (const o of objects) {
    if (o.type === 'wall') {
      const { start, end } = o.data.geometry;
      if (!inRoom(o, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 })) continue;
      const f = o.data.attributes.finishItemId;
      add('wall', nameOf(f?.left));
      add('wall', nameOf(f?.right));
    }
  }
  // Cabinets stand where their run puts them (no point of their own): the members (base and upper rows) of a run
  // whose start is in the room give their finishes.
  const members = new Set<string>();
  for (const o of objects)
    if (o.type === 'cabinet_run' && inRoom(o, o.data.geometry.start))
      for (const id of [...o.data.attributes.base, ...o.data.attributes.upper]) members.add(lower(id));
  for (const o of objects)
    if (o.type === 'cabinet_box' && members.has(lower(o.id))) add('cabinet', o.data.attributes.finish);
  return out;
}

// ---- The Plan tab's data, built on the server (EZD-1405; 11 Budgets: the field page's first download stays within
// its 200 KB, so the drawing list, the schemas and the elevation and detail code run on the server, and the phone
// draws the finished items; the pack keeps them for offline use). ----

// The phone draws marks (marks.ts), not items: a detail and an elevation come with the box their drawing fills.
export type PlanDetail = { id: string; number: number; title: string; marks: Mark[]; box: Box; pieces: DetailPiece[] };
export type PlanElevation = { key: string; title: string; marks: Mark[]; box: Box };
export type PlanFloor = {
  level: string;
  // Each with the Layers switch it belongs to (`g`).
  items: Mark[];
  callouts: PlanCallout[];
  bounds: Box | null;
  // Every elevation of the floor (All), in sheet order.
  elevations: PlanElevation[];
};
export type PlanRoom = {
  id: string;
  level: string;
  box: Box;
  // The keys of the floor's elevations of this room's walls.
  elevations: string[];
  finishes: FinishLine[];
};
export type FieldPlanData = {
  // The floor All opens on.
  firstLevel: string | null;
  floors: PlanFloor[];
  rooms: PlanRoom[];
  // Every room's finishes (All).
  finishes: FinishLine[];
  // The details the plan's bubbles open.
  details: PlanDetail[];
};

// Model inches to the 1/1000": enough for a phone screen, and a smaller stored pack.
function rounded<T>(value: T): T {
  if (typeof value === 'number') return (Math.round(value * 1000) / 1000) as T;
  if (Array.isArray(value)) return value.map(rounded) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = rounded(v);
    return out as T;
  }
  return value;
}

// EZD-1503 (AC-EZD-1503-1 "a keynote's Spanish in a detail opened on the phone"): `keynoteEs` answers a keynote's
// Spanish from the server lookup for a Spanish user (undefined: none yet); an opened detail lists that Spanish, and a
// keynote with no Spanish keeps its English. Only the phone's detail views read it: sheets and PDFs keep the English
// (13a R24 #9).
export type KeynoteSpanish = (english: string) => string | undefined;

function keynotesInSpanish(objects: ModelObject[], keynoteEs: KeynoteSpanish | null): ModelObject[] {
  if (keynoteEs === null) return objects;
  return objects.map((o) => {
    if (o.type !== 'detail') return o;
    const d = o.data as DetailData;
    return {
      ...o,
      data: { ...d, keynotes: d.keynotes.map((k) => ({ ...k, text: keynoteEs(k.text) ?? k.text })) },
    } as ModelObject;
  });
}

export function fieldPlanData(
  stored: readonly StoredObject[],
  finishNames: Readonly<Record<string, string>>,
  keynoteEs: KeynoteSpanish | null = null,
): FieldPlanData {
  const objects = keynotesInSpanish(parseObjects(stored), keynoteEs);
  const levels: string[] = [];
  const first = planLevel(objects, null);
  if (first !== null) levels.push(first);
  for (const o of objects) {
    if (o.type !== 'floor') continue;
    if (!levels.some((l) => lower(l) === lower(o.id))) levels.push(o.id);
  }
  const floors: PlanFloor[] = levels.map((level) => {
    const d = planDrawing(objects, level);
    return {
      level,
      items: marksOf(d.items, PLAN_IN_PER_PT),
      callouts: d.callouts,
      bounds: d.bounds,
      elevations: roomElevations(objects, level, null).map((e) => ({
        key: e.key,
        title: e.title,
        marks: marksOf(e.items, ELEVATION_IN_PER_PT),
        box: itemsBox(e.items),
      })),
    };
  });
  const rooms: PlanRoom[] = [];
  for (const o of objects) {
    if (o.type !== 'room') continue;
    const box = pointsBox(o.data.geometry.boundary);
    if (box === null) continue;
    rooms.push({
      id: o.id,
      level: o.data.level,
      box,
      elevations: roomElevations(objects, o.data.level, o.id).map((e) => e.key),
      finishes: roomFinishes(objects, o.id, finishNames),
    });
  }
  const detailIds = new Set(floors.flatMap((f) => f.callouts.map((c) => lower(c.detailId))));
  const details: PlanDetail[] = [];
  for (const id of detailIds) {
    const d = detailView(objects, id);
    if (d === null) continue;
    details.push({
      id: d.id,
      number: d.number,
      title: d.title,
      marks: marksOf(d.items, detailInPerPt(objects, id)),
      box: itemsBox(d.items),
      pieces: d.pieces,
    });
  }
  return rounded({
    firstLevel: first,
    floors,
    rooms,
    finishes: roomFinishes(objects, null, finishNames),
    details,
  });
}
