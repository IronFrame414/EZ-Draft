// EZD-1021 (AC-EZD-1021-1 "An exported IFC file opens in a free IFC viewer with the walls, openings and cabinets of the
// model"; vault/build/assumptions/EZD-1021.md Settled "AC-EZD-1021-1 'opens in a free IFC viewer'": "parsed with
// web-ifc ...; IfcWall, IfcOpeningElement, IfcDoor/IfcWindow and IfcFurniture counts equal the model's"; Settled
// "Writer, schema and units": IFC4, millimetres, "a 120" wall is 3048 mm"; "Proposed model only"; "no event").
// web-ifc is the parser and geometry engine of the free web IFC viewers; it runs here from its own wasm, no network.
// The model is ifc.fixture.ts. Expected sizes are worked by hand from it, inches × 25.4:
// - Walls A and B: 120" x 4.5" x 96" = 3048 x 114.3 x 2438.4 mm. Wall A's body is y 0 to 4.5" (0 to 114.3 mm).
// - Door: 36" x 80" at x 12" to 48" (304.8 to 1219.2 mm), top 2032 mm. Window: 36" x 48", x 72" to 108" (1828.8 to
//   2743.2 mm), sill 36" (914.4 mm), top 84" (2133.6 mm).
// - Cabinets: B36 at x 0 to 914.4, B24 at x 914.4 to 1524; 24" deep (y −609.6 to 0), 34.5" high (876.3 mm).
// - Floor 2 stands on floor 1's tallest wall (EZD-1022, AC-EZD-1022-2): 96" = 2438.4 mm. Wall D there is 144" long
//   along +y and 108" high: its top is at 2438.4 + 2743.2 = 5181.6 mm.
// web-ifc gives geometry in metres with y up (x → x, height → y, plan y → −z).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  IfcAPI,
  IFCBUILDINGSTOREY,
  IFCDOOR,
  IFCFURNITURE,
  IFCOPENINGELEMENT,
  IFCRELFILLSELEMENT,
  IFCRELVOIDSELEMENT,
  IFCSIUNIT,
  IFCWALL,
  IFCWINDOW,
} from 'web-ifc';
import type { ExportDeps } from '../../components/shell/export-actions';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';
import type { MessageKey } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { ifcGuid, stepReal, stepString, writeIfcModel, MM_PER_INCH } from '../../workers/ifc-model';
import { exportEntries } from '../export-menu';
import {
  BOX_24,
  BOX_36,
  BOX_DEMO,
  DOOR,
  FLOOR_1,
  FLOOR_2,
  ifcFixture,
  PROJECT,
  WALL_A,
  WALL_B,
  WALL_C,
  WALL_D,
  WINDOW,
} from './ifc.fixture';

const NOW = new Date('2026-12-07T15:04:05.000Z');
const write = () => writeIfcModel(ifcFixture(), { projectId: PROJECT, name: 'Model', now: NOW });

type Extent = { min: [number, number, number]; max: [number, number, number]; xs: number[]; ys: number[] };

describe('EZD-1021 the IFC file in web-ifc', () => {
  let api: IfcAPI;
  let model: number;
  const ids = (type: number): number[] => {
    const v = api.GetLineIDsWithType(model, type);
    return Array.from({ length: v.size() }, (_x, i) => v.get(i));
  };
  const idOf = (uuid: string, salt = 0): number => {
    const all = api.GetAllLines(model);
    for (let i = 0; i < all.size(); i += 1) {
      const line = api.GetLine(model, all.get(i)) as { GlobalId?: { value?: string } };
      if (line.GlobalId?.value === ifcGuid(uuid, salt)) return all.get(i);
    }
    throw new Error(`no entity for ${uuid}`);
  };
  // The world extent of one element's mesh, millimetres, as plan x, plan y and height.
  const extent = (expressId: number): Extent => {
    const out: Extent = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], xs: [], ys: [] };
    const mesh = api.GetFlatMesh(model, expressId);
    for (let g = 0; g < mesh.geometries.size(); g += 1) {
      const placed = mesh.geometries.get(g);
      const m = placed.flatTransformation;
      const geometry = api.GetGeometry(model, placed.geometryExpressID);
      const verts = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
      for (let i = 0; i < verts.length; i += 6) {
        const [x, y, z] = [verts[i]!, verts[i + 1]!, verts[i + 2]!];
        const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        // Metres with y up back to millimetres with z up.
        const p = [wx * 1000, -wz * 1000, wy * 1000] as const;
        for (const k of [0, 1, 2] as const) {
          out.min[k] = Math.min(out.min[k], p[k]);
          out.max[k] = Math.max(out.max[k], p[k]);
        }
        out.xs.push(p[0]);
        out.ys.push(p[2]);
      }
    }
    return out;
  };
  const expectExtent = (e: Extent, min: number[], max: number[]) => {
    for (const k of [0, 1, 2] as const) {
      expect(e.min[k]).toBeCloseTo(min[k]!, 1);
      expect(e.max[k]).toBeCloseTo(max[k]!, 1);
    }
  };

  beforeAll(async () => {
    api = new IfcAPI();
    await api.Init();
    model = api.OpenModel(new TextEncoder().encode(write().text));
  });

  it('opens as an IFC4 model in millimetres', () => {
    expect(model).toBeGreaterThanOrEqual(0);
    expect(api.GetModelSchema(model)).toBe('IFC4');
    const units = ids(IFCSIUNIT).map(
      (id) => api.GetLine(model, id) as { UnitType: { value: string }; Prefix: { value: string } | null; Name: { value: string } },
    );
    const length = units.find((u) => u.UnitType.value === 'LENGTHUNIT')!;
    expect(length.Prefix?.value).toBe('MILLI');
    expect(length.Name.value).toBe('METRE');
  });

  it('AC-1 holds the walls, openings and cabinets of the Proposed model, and nothing Demo', () => {
    // Walls A, B and D (C is Demo); the door and the window on A (the window on C is Demo); B36 and B24 (B18 is Demo).
    expect(ids(IFCWALL)).toHaveLength(3);
    expect(ids(IFCOPENINGELEMENT)).toHaveLength(2);
    expect(ids(IFCDOOR)).toHaveLength(1);
    expect(ids(IFCWINDOW)).toHaveLength(1);
    expect(ids(IFCFURNITURE)).toHaveLength(2);
    expect(ids(IFCRELVOIDSELEMENT)).toHaveLength(2);
    expect(ids(IFCRELFILLSELEMENT)).toHaveLength(2);
    expect(write().counts).toEqual({ walls: 3, openings: 2, doors: 1, windows: 1, cabinets: 2 });
    const text = write().text;
    for (const gone of [WALL_C, BOX_DEMO]) expect(text).not.toContain(ifcGuid(gone));
  });

  it('has one storey per floor, floor 2 on top of floor 1\'s tallest wall', () => {
    const storeys = ids(IFCBUILDINGSTOREY).map(
      (id) => api.GetLine(model, id) as { GlobalId: { value: string }; Name: { value: string }; Elevation: { value: number } },
    );
    expect(storeys.map((s) => [s.GlobalId.value, s.Name.value, s.Elevation.value])).toEqual([
      [ifcGuid(FLOOR_1), 'Floor 1', 0],
      [ifcGuid(FLOOR_2), 'Floor 2', 2438.4],
    ]);
  });

  it('draws a 120" wall 3048 mm long, 114.3 mm thick and 2438.4 mm high where the model has it', () => {
    expectExtent(extent(idOf(WALL_B)), [0, 1524, 0], [3048, 1524 + 114.3, 2438.4]);
    // Floor 2's wall: thickness on its left (−x for a wall along +y), from 2438.4 mm up to 5181.6 mm.
    expectExtent(extent(idOf(WALL_D)), [-114.3, 0, 2438.4], [0, 3657.6, 5181.6]);
  });

  it('cuts the door and the window out of their wall', () => {
    const wall = extent(idOf(WALL_A));
    expectExtent(wall, [0, 0, 0], [3048, 114.3, 2438.4]);
    const has = (list: number[], want: number) => list.some((v) => Math.abs(v - want) < 0.05);
    // The door's jambs and head, the window's jambs, sill and head are corners of the wall's mesh.
    for (const x of [304.8, 1219.2, 1828.8, 2743.2]) expect(has(wall.xs, x)).toBe(true);
    for (const z of [2032, 914.4, 2133.6]) expect(has(wall.ys, z)).toBe(true);
    // Wall B has no opening: only its own corners.
    const plain = extent(idOf(WALL_B));
    expect(plain.xs.every((x) => Math.abs(x) < 0.05 || Math.abs(x - 3048) < 0.05)).toBe(true);
    const voids = ids(IFCRELVOIDSELEMENT).map(
      (id) => api.GetLine(model, id) as { RelatingBuildingElement: { value: number }; RelatedOpeningElement: { value: number } },
    );
    expect(new Set(voids.map((r) => r.RelatingBuildingElement.value))).toEqual(new Set([idOf(WALL_A)]));
    expect(new Set(voids.map((r) => r.RelatedOpeningElement.value))).toEqual(new Set([idOf(DOOR, 1), idOf(WINDOW, 1)]));
  });

  it('fills each opening with its door or window, at the opening\'s size', () => {
    const door = api.GetLine(model, idOf(DOOR)) as {
      Name: { value: string };
      OverallHeight: { value: number };
      OverallWidth: { value: number };
    };
    expect(api.GetLineType(model, idOf(DOOR))).toBe(IFCDOOR);
    expect([door.Name.value, door.OverallWidth.value, door.OverallHeight.value]).toEqual(['Door 1', 914.4, 2032]);
    expect(api.GetLineType(model, idOf(WINDOW))).toBe(IFCWINDOW);
    const fills = ids(IFCRELFILLSELEMENT).map((id) => {
      const r = api.GetLine(model, id) as { RelatingOpeningElement: { value: number }; RelatedBuildingElement: { value: number } };
      return [r.RelatingOpeningElement.value, r.RelatedBuildingElement.value];
    });
    expect(fills).toEqual(
      expect.arrayContaining([
        [idOf(DOOR, 1), idOf(DOOR)],
        [idOf(WINDOW, 1), idOf(WINDOW)],
      ]),
    );
    const d = extent(idOf(DOOR));
    expect([d.min[0], d.max[0], d.min[2], d.max[2]].map((n) => Math.round(n * 10) / 10)).toEqual([304.8, 1219.2, 0, 2032]);
    const w = extent(idOf(WINDOW));
    expect([w.min[0], w.max[0], w.min[2], w.max[2]].map((n) => Math.round(n * 10) / 10)).toEqual([
      1828.8, 2743.2, 914.4, 2133.6,
    ]);
    // Each panel stands inside the wall's thickness (y 0 to 114.3 mm).
    for (const e of [d, w]) {
      expect(e.min[1]).toBeGreaterThanOrEqual(-0.05);
      expect(e.max[1]).toBeLessThanOrEqual(114.35);
    }
  });

  it('stands each cabinet where its run puts it, as IfcFurniture named by its code', () => {
    expectExtent(extent(idOf(BOX_36)), [0, -609.6, 0], [914.4, 0, 876.3]);
    expectExtent(extent(idOf(BOX_24)), [914.4, -609.6, 0], [1524, 0, 876.3]);
    expect((api.GetLine(model, idOf(BOX_36)) as { Name: { value: string } }).Name.value).toBe('B36');
    expect(api.GetLineType(model, idOf(BOX_24))).toBe(IFCFURNITURE);
  });
});

describe('EZD-1021 the IFC text', () => {
  it('is an ISO 10303-21 file of schema IFC4 that writes the same bytes for the same model', () => {
    const { text } = write();
    expect(text.startsWith('ISO-10303-21;\nHEADER;\n')).toBe(true);
    expect(text).toContain("FILE_SCHEMA(('IFC4'));");
    expect(text).toContain("FILE_NAME('Model.ifc','2026-12-07T15:04:05'");
    expect(text.endsWith('ENDSEC;\nEND-ISO-10303-21;\n')).toBe(true);
    expect(text).toContain('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
    // A 120" wall is 3048 mm (Settled "Writer, schema and units").
    expect(MM_PER_INCH).toBe(25.4);
    expect(text).toContain('IFCCARTESIANPOINT((3048.,0.))');
    expect(write().text).toBe(text);
    // Every byte is printable ASCII or a line feed.
    expect(/^[\n\x20-\x7e]*$/.test(text)).toBe(true);
  });

  it('writes reals with their point, and strings with quotes doubled and other alphabets escaped', () => {
    expect(stepReal(3048)).toBe('3048.');
    expect(stepReal(4.5 * 25.4)).toBe('114.3');
    expect(stepReal(0)).toBe('0.');
    expect(stepReal(-0.00000001)).toBe('0.');
    expect(stepReal(-609.6)).toBe('-609.6');
    expect(stepString("O'Brien \\ kitchen")).toBe("'O''Brien \\\\ kitchen'");
    expect(stepString('Baño')).toBe("'Ba\\X2\\00F1\\X0\\o'");
  });

  it('makes a 22-character GlobalId from an id, a different one for each salt, the same each time', () => {
    const guid = ifcGuid(WALL_A);
    expect(guid).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    expect(ifcGuid(WALL_A)).toBe(guid);
    expect(new Set([guid, ifcGuid(WALL_A, 1), ifcGuid(WALL_A, 2), ifcGuid(WALL_B)]).size).toBe(4);
    // The all-zero and all-one ids, by the buildingSMART compression (2 bits, then 21 groups of 6 bits).
    expect(ifcGuid('00000000-0000-0000-0000-000000000000')).toBe('0000000000000000000000');
    expect(ifcGuid('ffffffff-ffff-ffff-ffff-ffffffffffff')).toBe('3$$$$$$$$$$$$$$$$$$$$$');
    expect(() => ifcGuid('not-an-id')).toThrow('ifc_bad_id');
  });

  it('a model with no floors still writes a file with its project', () => {
    const { text, counts } = writeIfcModel(new Map(), { projectId: PROJECT, name: 'Model', now: NOW });
    expect(counts).toEqual({ walls: 0, openings: 0, doors: 0, windows: 0, cabinets: 0 });
    expect(text).toContain(`IFCPROJECT('${ifcGuid(PROJECT)}'`);
    expect(text).not.toContain('IFCBUILDINGSTOREY');
  });
});

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? `{${k}}`));

describe('EZD-1021 BIM model (IFC) entry', () => {
  const setup = (makeIfc: (objects: unknown, input: { projectId: string; name: string }) => Promise<Uint8Array>) => {
    const toasts: string[] = [];
    const downloads: [string, string][] = [];
    const fetched = vi.fn();
    const deps: ExportDeps = {
      fetch: fetched as never,
      wait: async () => {},
      download: (url, name) => downloads.push([url, name]),
    };
    const objects = ifcFixture();
    const entries = exportEntries({
      projectId: PROJECT,
      t,
      sync: () => null,
      objects: () => objects,
      toast: (key) => toasts.push(t(key)),
      deps,
      makeIfc: makeIfc as never,
    });
    return { entry: entries.find((e) => e.id === 'model_ifc')!, entries, toasts, downloads, fetched, objects };
  };

  it('is listed after the 3D model, works offline, and its messages come with the menu slice', () => {
    const { entries, entry } = setup(async () => new Uint8Array());
    const ids = entries.map((e) => e.id);
    expect(ids.indexOf('model_ifc')).toBe(ids.indexOf('model_3d') + 1);
    expect(entry.label).toBe('BIM model (IFC)');
    expect(entry.offlineHint).toBeUndefined();
    for (const k of ['model_ifc', 'generating_ifc', 'ifc_file', 'ifc_name'] as const)
      expect(exportMenuSlice[`office.export_menu.${k}`]).toBe(en[`office.export_menu.${k}`]);
  });

  it('says it is generating, writes the open model and downloads Model.ifc, asking no server', async () => {
    const made = vi.fn(async () => new TextEncoder().encode(write().text));
    const s = setup(made);
    expect(await s.entry.run()).toBeUndefined();
    expect(s.toasts).toEqual(['Generating IFC…']);
    expect(made).toHaveBeenCalledWith(s.objects, { projectId: PROJECT, name: 'Model' });
    expect(s.downloads).toHaveLength(1);
    expect(s.downloads[0]![1]).toBe('Model.ifc');
    const file = await (await fetch(s.downloads[0]![0])).text();
    expect(file).toBe(write().text);
    expect(s.fetched).not.toHaveBeenCalled();
  });

  it('says the export failed when the file cannot be written, and downloads nothing', async () => {
    const s = setup(async () => {
      throw new Error('ifc_failed');
    });
    await s.entry.run();
    expect(s.toasts).toEqual(['Generating IFC…', "Couldn't export. Try again."]);
    expect(s.downloads).toEqual([]);
  });

  it('does nothing while the editor has no model', async () => {
    const toasts: string[] = [];
    const entry = exportEntries({
      projectId: PROJECT,
      t,
      sync: () => null,
      objects: () => null,
      toast: (key) => toasts.push(t(key)),
    }).find((e) => e.id === 'model_ifc')!;
    await entry.run();
    expect(toasts).toEqual([]);
  });
});
