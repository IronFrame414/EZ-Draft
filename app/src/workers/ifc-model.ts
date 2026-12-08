// EZD-1021 (Q-0220 "In v1: ... IFC export"; AC-EZD-1021-1 "An exported IFC file opens in a free IFC viewer with the
// walls, openings and cabinets of the model"; vault/build/assumptions/EZD-1021.md Settled "Writer, schema and units":
// "A hand-written IFC4 (ISO 16739-1:2018) STEP writer in the worker, no runtime package: walls IfcWall with an extruded
// solid; openings IfcOpeningElement with IfcRelVoidsElement; doors and windows IfcDoor/IfcWindow with
// IfcRelFillsElement; cabinets IfcFurniture; one IfcBuildingStorey per floor; millimetres (inches × 25.4; a 120" wall
// is 3048 mm)"; Settled "Proposed model only"): the model as the text of an IFC4 file. Pure; run by
// ifc-export.worker.ts.
// What is written, as the 3D view and the GLB draw it (lazy/scene-3d/scene.ts, lazy/exporters/model-export.ts):
// - The Proposed model: Existing and New objects, no Demo (Q-0667). No design option patches.
// - One IfcBuildingStorey per floor, at the floor's elevation (geometry floorElevations, EZD-1022). An object whose
//   level is not a floor is left out, as in 3D.
// - A wall is its 3D box (geometry wallSolid): its length by its thickness, as high as the wall (under a sloped
//   ceiling: its highest point; the IFC wall has a flat top). Its placement is at the start of its left face, x along
//   the wall.
// - An opening on a written wall is an IfcOpeningElement through the wall's whole thickness (IfcRelVoidsElement), and
//   an IfcDoor (doors and garage doors) or IfcWindow that fills it (IfcRelFillsElement), a thin panel in the middle of
//   the wall. An opening off a wall, or on a wall that is not written, is left out: there is nothing to cut.
// - Every cabinet run member (box, filler, panel, corner, shelf) is an IfcFurniture: the box the 3D view draws
//   (geometry objectSolids, kind 'cabinet').
// Nothing else of the model is written (the acceptance criterion names walls, openings and cabinets).
// Lengths are millimetres with z up; a GlobalId is worked from the object's own id, so the same model writes the same
// ids each time. IFC4 lets OwnerHistory be unset, so the file names no person or company.
// Only geometry's scene3d part is loaded (types alone from the rest), so the worker stays small.
import type { OpeningData, WallData } from '@ezdraft/geometry';
import { floorElevations, objectSolids, wallSolid, type SolidSource } from '@ezdraft/geometry/scene3d';
import type { Objects } from '../editor/model/patches';

/** Inches to millimetres (the file's length unit). */
export const MM_PER_INCH = 25.4;

/** Display only: the thickness of the panel that stands for a door or window (the model holds none), inches. */
export const IFC_PANEL_THICKNESS_IN = 1.5;

/** The Defaults wall height a floor with no walls and no typed height stands under (geometry walls/wall.ts). */
const DEFAULT_WALL_HEIGHT_IN = 96;

const CABINET_TYPES = new Set([
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

export type IfcInput = {
  /** The project's id: the IfcProject's GlobalId is worked from it. */
  readonly projectId: string;
  /** The name of the IfcProject and of the file in its header. */
  readonly name: string;
  /** The header's time stamp. */
  readonly now: Date;
};

export type IfcCounts = { walls: number; openings: number; doors: number; windows: number; cabinets: number };

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/**
 * The 22-character IFC GlobalId of a UUID (the buildingSMART compressed form: 2 bits, then 21 groups of 6). `salt`
 * (1 to 15) gives the other entities made for one object (its opening element, its relationships) their own ids: it
 * changes the UUID's version digit, which is 4 in every object id, so a salted id is never another object's id.
 */
export function ifcGuid(uuid: string, salt = 0): string {
  const hex = uuid.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex) || !Number.isInteger(salt) || salt < 0 || salt > 15) throw new Error('ifc_bad_id');
  let n = BigInt(`0x${hex}`) ^ (BigInt(salt) << 76n);
  let out = '';
  for (let i = 0; i < 22; i += 1) {
    out = GUID_CHARS[Number(n & 63n)]! + out;
    n >>= 6n;
  }
  return out;
}

/** A STEP string: quotes and backslashes doubled, anything outside printable ASCII as \X2\....\X0\. */
export function stepString(text: string): string {
  let out = "'";
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0x27) out += "''";
    else if (c === 0x5c) out += '\\\\';
    else if (c >= 0x20 && c <= 0x7e) out += text[i];
    else out += `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`;
  }
  return `${out}'`;
}

/** A STEP real: at most `digits` decimals (four: a ten-thousandth of a millimetre), always with its point ("3048.", "114.3"). */
export function stepReal(v: number, digits = 4): string {
  if (!Number.isFinite(v)) throw new Error('ifc_bad_number');
  const fixed = v.toFixed(digits).replace(/0+$/, '');
  return /^-0\.$/.test(fixed) ? '0.' : fixed;
}

const mm = (inches: number) => stepReal(inches * MM_PER_INCH);

type Loose = {
  geometry?: Record<string, unknown>;
  level?: unknown;
  status?: unknown;
  attributes?: Record<string, unknown>;
  name?: unknown;
  order?: unknown;
  heightToNext?: unknown;
};

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
// The Proposed view (Q-0667): Existing and New shown, Demo hidden.
const proposed = (status: unknown) => status !== 'demo';
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

type P2 = readonly [number, number];

/** The model's Proposed walls, openings and cabinets as an IFC4 file, and how many of each it holds. */
export function writeIfcModel(objects: Objects, input: IfcInput): { text: string; counts: IfcCounts } {
  const lines: string[] = [];
  const add = (entity: string): string => {
    lines.push(`#${lines.length + 1}=${entity};`);
    return `#${lines.length}`;
  };
  const counts: IfcCounts = { walls: 0, openings: 0, doors: 0, windows: 0, cabinets: 0 };

  const origin = add('IFCCARTESIANPOINT((0.,0.,0.))');
  const up = add('IFCDIRECTION((0.,0.,1.))');
  const east = add('IFCDIRECTION((1.,0.,0.))');
  const world = add(`IFCAXIS2PLACEMENT3D(${origin},${up},${east})`);
  const units = add(
    `IFCUNITASSIGNMENT((${[
      add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)'),
      add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'),
      add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'),
      add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)'),
    ].join(',')}))`,
  );
  const context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${world},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${context},$,.MODEL_VIEW.,$)`);
  const project = add(
    `IFCPROJECT('${ifcGuid(input.projectId)}',$,${stepString(input.name)},$,$,$,$,(${context}),${units})`,
  );

  // A placement at (x, y, z) inches in its parent's axes, its x axis turned to `dir` in plan.
  const placement = (parent: string | null, at: readonly [number, number, number], dir?: P2): string => {
    const point = add(`IFCCARTESIANPOINT((${mm(at[0])},${mm(at[1])},${mm(at[2])}))`);
    const x = dir === undefined ? east : add(`IFCDIRECTION((${stepReal(dir[0], 12)},${stepReal(dir[1], 12)},0.))`);
    const axes = add(`IFCAXIS2PLACEMENT3D(${point},${up},${x})`);
    return add(`IFCLOCALPLACEMENT(${parent ?? '$'},${axes})`);
  };
  // The shape of a plan outline (inches, in the placement's axes) pushed up by `height`. Counter-clockwise from above.
  const prism = (outline: readonly P2[], height: number): string => {
    let area = 0;
    for (let i = 0; i < outline.length; i += 1) {
      const a = outline[i]!;
      const b = outline[(i + 1) % outline.length]!;
      area += a[0] * b[1] - b[0] * a[1];
    }
    const ring = area < 0 ? [...outline].reverse() : [...outline];
    const points = [...ring, ring[0]!].map((p) => add(`IFCCARTESIANPOINT((${mm(p[0])},${mm(p[1])}))`));
    const profile = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${points.join(',')}))`)})`);
    const solid = add(`IFCEXTRUDEDAREASOLID(${profile},${world},${up},${mm(height)})`);
    const shape = add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shape}))`);
  };
  const rectangle = (x0: number, y0: number, x1: number, y1: number): P2[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];

  const sitePlace = placement(null, [0, 0, 0]);
  const site = add(
    `IFCSITE('${ifcGuid(input.projectId, 1)}',$,'Site',$,$,${sitePlace},$,$,.ELEMENT.,$,$,$,$,$)`,
  );
  const buildingPlace = placement(sitePlace, [0, 0, 0]);
  const building = add(
    `IFCBUILDING('${ifcGuid(input.projectId, 2)}',$,'Building',$,$,${buildingPlace},$,$,.ELEMENT.,$,$,$)`,
  );
  add(`IFCRELAGGREGATES('${ifcGuid(input.projectId, 3)}',$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES('${ifcGuid(input.projectId, 4)}',$,$,$,${site},(${building}))`);

  // The floors, by order then id (as the floor tools list them), and each one's elevation.
  const floors: { id: string; key: string; name: string; order: number; heightToNext: number | null }[] = [];
  const stackWalls: { level: string; height: number }[] = [];
  for (const [id, v] of objects) {
    const d = v.data as Loose;
    if (v.type === 'floor' && finite(d.order)) {
      floors.push({
        id,
        key: id.toLowerCase(),
        name: typeof d.name === 'string' ? d.name : '',
        order: d.order,
        heightToNext: finite(d.heightToNext) ? d.heightToNext : null,
      });
    } else if (v.type === 'wall') {
      const h = d.attributes?.height;
      if (typeof d.level === 'string' && finite(h) && h > 0) stackWalls.push({ level: d.level, height: h });
    }
  }
  floors.sort((a, b) => a.order - b.order || byId(a, b));
  const elevations = floorElevations(floors, stackWalls, DEFAULT_WALL_HEIGHT_IN);
  const floorKeys = new Set(floors.map((f) => f.key));
  const floorOf = (d: Loose): string | null => {
    const l = typeof d.level === 'string' ? d.level.toLowerCase() : null;
    return l !== null && floorKeys.has(l) ? l : null;
  };

  // Each floor's walls, each wall's openings, and each floor's cabinet objects.
  const wallsOn = new Map<string, { id: string; data: Loose }[]>();
  const hosted = new Map<string, { id: string; data: Loose }[]>();
  const cabinetsOn = new Map<string, SolidSource[]>();
  const push = <T>(map: Map<string, T[]>, key: string, item: T) => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [item]);
    else list.push(item);
  };
  for (const [id, v] of objects) {
    const d = v.data as Loose;
    const floor = floorOf(d);
    if (floor === null) continue;
    if (v.type === 'wall') push(wallsOn, floor, { id, data: d });
    else if (v.type === 'opening' && proposed(d.status)) {
      const host = d.geometry?.hostWallId;
      if (typeof host === 'string') push(hosted, host.toLowerCase(), { id, data: d });
    } else if (CABINET_TYPES.has(v.type)) push(cabinetsOn, floor, { id, type: v.type, data: v.data });
  }

  const storeys: string[] = [];
  for (const floor of floors) {
    const storeyPlace = placement(buildingPlace, [0, 0, elevations.get(floor.key) ?? 0]);
    const storey = add(
      `IFCBUILDINGSTOREY('${ifcGuid(floor.id)}',$,${stepString(floor.name)},$,$,${storeyPlace},$,$,.ELEMENT.,${mm(
        elevations.get(floor.key) ?? 0,
      )})`,
    );
    storeys.push(storey);
    const contained: string[] = [];
    const floorWalls = (wallsOn.get(floor.key) ?? []).sort(byId);

    for (const wall of floorWalls) {
      if (!proposed(wall.data.status)) continue;
      const openings = (hosted.get(wall.id.toLowerCase()) ?? []).sort(byId);
      let solid: ReturnType<typeof wallSolid> = null;
      try {
        solid = wallSolid(
          { data: wall.data as unknown as WallData },
          openings.map((o) => ({ data: o.data as unknown as OpeningData })),
        );
      } catch {
        // A wall the 3D code cannot read is left out, as in 3D.
        solid = null;
      }
      if (solid === null || !(solid.thickness > 0) || !(solid.height > 0)) continue;
      const t = solid.thickness;
      // x along the wall, y to its left: the body lies from the left face (y 0) to the right face (y −thickness).
      const wallPlace = placement(storeyPlace, [solid.origin.x, solid.origin.y, 0], [solid.along.x, solid.along.y]);
      const wallEntity = add(
        `IFCWALL('${ifcGuid(wall.id)}',$,'Wall',$,$,${wallPlace},${prism(
          rectangle(0, -t, solid.length, 0),
          solid.height,
        )},${stepString(wall.id)},$)`,
      );
      contained.push(wallEntity);
      counts.walls += 1;

      const start = (wall.data.geometry as { start: { x: number; y: number } }).start;
      for (const o of openings) {
        const a = o.data.attributes ?? {};
        const c = o.data.geometry?.center as { x?: unknown; y?: unknown } | undefined;
        const { width, height } = a;
        const sill = a.sillHeight;
        if (!finite(width) || !finite(height) || !finite(sill) || !finite(c?.x) || !finite(c?.y)) continue;
        if (!(width > 0) || !(height > 0)) continue;
        const centre = (c.x - start.x) * solid.along.x + (c.y - start.y) * solid.along.y;
        const at = [centre - width / 2, 0, sill] as const;
        const hole = add(
          `IFCOPENINGELEMENT('${ifcGuid(o.id, 1)}',$,'Opening',$,$,${placement(wallPlace, at)},${prism(
            rectangle(0, -t, width, 0),
            height,
          )},${stepString(o.id)},.OPENING.)`,
        );
        add(`IFCRELVOIDSELEMENT('${ifcGuid(o.id, 2)}',$,$,$,${wallEntity},${hole})`);
        counts.openings += 1;
        const panel = Math.min(t, IFC_PANEL_THICKNESS_IN);
        const shape = prism(rectangle(0, -t / 2 - panel / 2, width, -t / 2 + panel / 2), height);
        const number = finite(a.number) ? ` ${a.number}` : '';
        const window = a.kind === 'window';
        const label = window ? 'Window' : a.kind === 'garage_door' ? 'Garage door' : 'Door';
        const filling = add(
          `${window ? 'IFCWINDOW' : 'IFCDOOR'}('${ifcGuid(o.id)}',$,${stepString(label + number)},$,$,${placement(
            wallPlace,
            at,
          )},${shape},${stepString(o.id)},${mm(height)},${mm(width)},$,$,$)`,
        );
        add(`IFCRELFILLSELEMENT('${ifcGuid(o.id, 3)}',$,$,$,${hole},${filling})`);
        contained.push(filling);
        if (window) counts.windows += 1;
        else counts.doors += 1;
      }
    }

    // The cabinets: each run places its members, read with the floor's walls (a run's front faces away from its wall).
    const cabinetSources = cabinetsOn.get(floor.key) ?? [];
    if (cabinetSources.length > 0) {
      const sources = [...cabinetSources, ...floorWalls.map((w) => ({ id: w.id, type: 'wall', data: w.data }))];
      let solids: ReturnType<typeof objectSolids> = new Map();
      try {
        solids = objectSolids(sources, { ceilingAt: () => null, heightOf: () => null });
      } catch {
        solids = new Map();
      }
      for (const source of [...cabinetSources].sort(byId)) {
        const made = solids.get(source.id);
        const d = source.data as Loose;
        if (made === undefined || made.kind !== 'cabinet' || !proposed(d.status)) continue;
        for (const box of made.boxes) {
          // Eight corners: the bottom four, then the top four.
          const bottom = box[0]![2];
          const top = box[4]![2];
          if (!(top > bottom)) continue;
          const code = d.attributes?.code;
          const name = typeof code === 'string' && code !== '' ? code : 'Cabinet';
          contained.push(
            add(
              `IFCFURNITURE('${ifcGuid(source.id)}',$,${stepString(name)},$,$,${placement(storeyPlace, [
                0,
                0,
                bottom,
              ])},${prism(
                box.slice(0, 4).map((p) => [p[0], p[1]] as const),
                top - bottom,
              )},${stepString(source.id)},$)`,
            ),
          );
          counts.cabinets += 1;
        }
      }
    }
    if (contained.length > 0)
      add(
        `IFCRELCONTAINEDINSPATIALSTRUCTURE('${ifcGuid(floor.id, 1)}',$,$,$,(${contained.join(',')}),${storey})`,
      );
  }
  if (storeys.length > 0)
    add(`IFCRELAGGREGATES('${ifcGuid(input.projectId, 5)}',$,$,$,${building},(${storeys.join(',')}))`);

  const stamp = input.now.toISOString().slice(0, 19);
  const text = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${stepString(`${input.name}.ifc`)},'${stamp}',(''),(''),'EZ Draft','EZ Draft','');`,
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
  return { text, counts };
}
