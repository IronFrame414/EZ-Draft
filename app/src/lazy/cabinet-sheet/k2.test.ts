// EZD-3081 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row K2 "Cabinet elevations: every
// wall with cabinets; printed dark: cabinets, with height dimensions"; "Scale and paper" "Elevations use 1/2\" = 1'-0\"
// by default"; audit decision "Spec Q9" "each side of an island or peninsula ... on the cabinet elevations sheet. A
// peninsula's attached end has no elevation"; AC-EZD-3081-1 to -4): K-2 Cabinet elevations on the sample kitchen
// (geometry fixtures/sample-kitchen.ts: base and wall cabinets on the north wall's room face, REF36 with W3615 over it
// and T2484 on the east wall's room face, nothing on the south and west walls, an island run B24 DB24 B24).
// Expected heights come from the spec's height rules as AC-EZD-3047-1 states them: base 34 1/2", counter 36", wall
// cabinet 30" (54" to 84"), wall cabinet top 84"; text in feet and inches by the length formatter, as EZD-3047 prints.
import { describe, expect, it, vi } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  parseStoredObject,
  sampleKitchenModel,
  sheetInk,
  SHEET_GRAY_INK,
  type DrawingItem,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { elevationViewportLists, runSheetJob, sheetJob } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { writePdf } from '../../server/jobs/pdf-export/write-pdf';
import { defaultViewports, sheetScaleLabel } from '../../lib/sheets/viewport';
import { defaultSheetSet, defaultSheetSetData } from '../../lib/sheets/sheet-set';
import { createModelStore } from '../../editor/model/model-store';
import type { SheetRenderer } from '../sheets';
import { createSheetsScreen } from '../sheets-screen/sheets-screen-store';
import {
  cabinetElevationDimensions,
  cabinetElevationSubjects,
  cabinetElevationTitle,
  cabinetElevationViewportLists,
  cabinetSheetJob,
  type CabinetElevationSubject,
} from './index';

const K2 = 'K-2';
const HALF_INCH = 0.5 / 12;
const HALF_INCH_LABEL = `1/2" = 1'-0"`;
const MODEL = sampleKitchenModel();
const LEVEL = MODEL.find((o) => o.type === 'floor')!.id;
const lower = (s: string) => s.toLowerCase();

type Geo = {
  geometry: { start: { x: number; y: number }; end: { x: number; y: number } };
  status: string;
};
const walls = MODEL.filter((o) => o.type === 'wall' && (o.data as Geo).status !== 'demo');
const geo = (o: StoredObject) => (o.data as Geo).geometry;
const maxX = Math.max(...walls.map((w) => geo(w).end.x));
const maxY = Math.max(...walls.map((w) => geo(w).end.y));
const NORTH = walls.find((w) => geo(w).start.y === maxY && geo(w).end.y === maxY)!;
const EAST = walls.find((w) => geo(w).start.x === maxX && geo(w).end.x === maxX)!;
const SOUTH = walls.find((w) => geo(w).start.y === 0 && geo(w).end.y === 0)!;
const WEST = walls.find((w) => geo(w).start.x === 0 && geo(w).end.x === 0)!;
const ISLAND = MODEL.find(
  (o) =>
    o.type === 'cabinet_run' &&
    (o.data as { attributes: { kind?: string } }).attributes.kind === 'island',
)!;

const parse = (objects: readonly StoredObject[]) =>
  objects.map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`object ${o.id} does not parse`);
    return r.object;
  }) as ModelObject[];

// The island run made a peninsula attached to the west wall at its start (left) end.
function peninsulaModel(): StoredObject[] {
  return MODEL.map((o) => {
    if (o.id !== ISLAND.id) return o;
    const data = o.data as { attributes: Record<string, unknown> };
    return {
      ...o,
      data: {
        ...data,
        attributes: { ...data.attributes, kind: 'peninsula', attachedWallId: WEST.id },
      },
    };
  });
}

// The walls numbered as the server numbers them on save (south 1, east 2, north 3, west 4).
function numberedModel(): StoredObject[] {
  const n = new Map([SOUTH, EAST, NORTH, WEST].map((w, i) => [w.id, i + 1]));
  return MODEL.map((o) => {
    const k = n.get(o.id);
    if (k === undefined) return o;
    const data = o.data as { attributes: Record<string, unknown> };
    return { ...o, data: { ...data, attributes: { ...data.attributes, number: k } } };
  });
}

// The permit set's default paper (11x17, audit decision 4), so the preview and the PDF share one page size.
function request(objects: readonly StoredObject[] = MODEL, sheet = K2): SheetRenderRequest {
  return {
    objects: new Map(
      objects.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }]),
    ) as never,
    size: defaultSheetSetData('permit').size,
    viewports: defaultViewports(sheet).map(({ kind, level, view, scale }) => ({
      kind,
      level,
      view,
      scale,
    })),
    sheet,
  };
}
const jobInput = (objects: readonly StoredObject[] = MODEL) => sheetJobInputs(request(objects))[0]!;
const key = (s: CabinetElevationSubject) =>
  s.kind === 'wall' ? `wall ${lower(s.wallId)} ${s.side}` : `run ${lower(s.runId)} ${s.side}`;
const textsOf = (items: readonly DrawingItem[]) =>
  items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));

const TENANT = '30810000-0000-4000-8000-0000000000f0';
const PROJECT = '30810000-0000-4000-8000-0000000000f1';
const setPages = (objects: readonly StoredObject[] = MODEL) =>
  buildSetPages(stubDb(), {
    tenantId: TENANT,
    projectId: PROJECT,
    objects: [...objects],
    scopeTrades: [],
    kind: 'permit',
  });

describe("EZD-3081 AC-EZD-3081-1: the north and east walls and the island's four sides, none for south and west", () => {
  const subjects = cabinetElevationSubjects(parse(MODEL), LEVEL);

  it('draws the east and north room faces, then the island front, back, left end and right end', () => {
    expect(subjects.map(key)).toEqual([
      `wall ${lower(EAST.id)} left`,
      `wall ${lower(NORTH.id)} right`,
      `run ${lower(ISLAND.id)} front`,
      `run ${lower(ISLAND.id)} back`,
      `run ${lower(ISLAND.id)} left`,
      `run ${lower(ISLAND.id)} right`,
    ]);
  });

  it('has no elevation of the south or west wall, which host no cabinet', () => {
    for (const w of [SOUTH, WEST])
      expect(subjects.some((s) => s.kind === 'wall' && lower(s.wallId) === lower(w.id))).toBe(
        false,
      );
  });

  it('the K-2 viewport draws six elevations, each in its own cell and each with its own title', () => {
    const input = jobInput(numberedModel());
    const cells = cabinetElevationViewportLists(
      input.objects,
      input.level,
      input.view,
      input.area,
      input.scale,
    );
    expect(cells.map((c) => c.title)).toEqual([
      'WALL 2 · KITCHEN',
      'WALL 3 · KITCHEN',
      'ISLAND · FRONT',
      'ISLAND · BACK',
      'ISLAND · LEFT END',
      'ISLAND · RIGHT END',
    ]);
    for (const c of cells) expect(textsOf(c.list.items)).toContain(c.title);
    const areas = cells.map((c) => `${c.area.x} ${c.area.y}`);
    expect(new Set(areas).size).toBe(6);
  });

  it('an unnumbered wall reads NEW WALL with its room', () => {
    const objects = parse(MODEL);
    expect(cabinetElevationTitle({ kind: 'wall', wallId: NORTH.id, side: 'right' }, objects)).toBe(
      'NEW WALL · KITCHEN',
    );
  });
});

describe('EZD-3081 AC-EZD-3081-2: the north elevation prints its cabinet heights as dimension text', () => {
  const objects = parse(MODEL);
  const north: CabinetElevationSubject = { kind: 'wall', wallId: NORTH.id, side: 'right' };
  const dims = cabinetElevationDimensions(north, objects, HALF_INCH);

  it('base cabinet 34 1/2", counter 36", wall cabinet 30" and wall cabinet top 84", nothing else', () => {
    expect(dims.map((d) => [d.kind, d.length, d.text])).toEqual([
      ['base_cabinet_height', 34.5, `2' 10 1/2"`],
      ['counter_height', 36, `3' 0"`],
      ['wall_cabinet_height', 30, `2' 6"`],
      ['wall_cabinet_top', 84, `7' 0"`],
    ]);
    expect(dims.find((d) => d.kind === 'wall_cabinet_height')!.from.y).toBe(54);
  });

  it('the north elevation drawing prints those four texts on the dimensions layer, dark', () => {
    const input = jobInput();
    const cells = cabinetElevationViewportLists(
      input.objects,
      input.level,
      input.view,
      input.area,
      input.scale,
    );
    const northCell = cells.find(
      (c) => c.subject.kind === 'wall' && c.subject.wallId === NORTH.id,
    )!;
    const dimItems = northCell.list.items.filter((i) => i.layer === 'dimensions');
    expect(textsOf(dimItems)).toEqual([`2' 10 1/2"`, `3' 0"`, `2' 6"`, `7' 0"`]);
    for (const i of dimItems) expect(sheetInk(i)).toBe('#000000');
  });

  it('the cabinets print dark and the wall outline gray; no device is drawn', () => {
    const input = jobInput();
    const cells = cabinetElevationViewportLists(
      input.objects,
      input.level,
      input.view,
      input.area,
      input.scale,
    );
    const northCell = cells.find(
      (c) => c.subject.kind === 'wall' && c.subject.wallId === NORTH.id,
    )!;
    const boxes = new Set(MODEL.filter((o) => o.type === 'cabinet_box').map((o) => lower(o.id)));
    const devices = new Set(MODEL.filter((o) => o.type === 'device').map((o) => lower(o.id)));
    const cabinetItems = northCell.list.items.filter((i) => boxes.has(lower(i.objectId)));
    expect(cabinetItems.length).toBeGreaterThan(0);
    for (const i of cabinetItems) expect(sheetInk(i)).toBe('#000000');
    const wallItems = northCell.list.items.filter(
      (i) => lower(i.objectId) === lower(NORTH.id) && i.kind === 'line',
    );
    expect(wallItems.length).toBeGreaterThan(0);
    for (const i of wallItems) expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
    expect(northCell.list.items.some((i) => devices.has(lower(i.objectId)))).toBe(false);
  });

  it('each island side prints its base height 34 1/2" and counter height 36"', () => {
    for (const side of ['front', 'back', 'left', 'right'] as const) {
      const d = cabinetElevationDimensions(
        { kind: 'run', runId: ISLAND.id, side },
        objects,
        HALF_INCH,
      );
      expect(
        d.map((x) => [x.kind, x.length]),
        side,
      ).toEqual([
        ['base_cabinet_height', 34.5],
        ['counter_height', 36],
      ]);
    }
  });

  it('the sheet SVG prints the dimension texts as text', () => {
    const { markup } = cabinetSheetJob(jobInput());
    const printed = [...markup.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) =>
      m[1]!.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'"),
    );
    for (const t of [`2' 10 1/2"`, `3' 0"`, `2' 6"`, `7' 0"`]) expect(printed).toContain(t);
  });
});

describe('EZD-3081 AC-EZD-3081-3: every K-2 elevation is at 1/2" = 1\'-0" and the title block says so', () => {
  it('K-2 has one proposed elevation viewport at 1/2" by default', () => {
    expect(defaultViewports(K2).map((v) => [v.kind, v.view, v.scale])).toEqual([
      ['elevation', 'proposed', '1/2'],
    ]);
    expect(sheetScaleLabel(defaultViewports(K2))).toBe(HALF_INCH_LABEL);
  });

  it('the preview job and every PDF elevation are at 1/2" = 1\'-0", and the title block reads that scale', async () => {
    expect(jobInput().scale).toBeCloseTo(HALF_INCH, 12);
    const page = (await setPages()).pages.get(K2)!;
    expect(page).toBeDefined();
    expect(page.viewports).toHaveLength(6);
    for (const v of page.viewports) expect(v.scale).toBeCloseTo(HALF_INCH, 12);
    expect(page.scaleLabel).toBe(HALF_INCH_LABEL);
  });
});

describe('EZD-3081 AC-EZD-3081-4: no peninsula attached end; the preview and the PDF from one drawing list', () => {
  it('a peninsula attached to the west wall at its start gets front, back and right end, no left end', () => {
    const subjects = cabinetElevationSubjects(parse(peninsulaModel()), LEVEL);
    expect(subjects.filter((s) => s.kind === 'run').map((s) => s.side)).toEqual([
      'front',
      'back',
      'right',
    ]);
    const input = jobInput(peninsulaModel());
    const cells = cabinetElevationViewportLists(
      input.objects,
      input.level,
      input.view,
      input.area,
      input.scale,
    );
    expect(cells).toHaveLength(5);
    expect(cells.map((c) => c.title)).not.toContain('ISLAND · LEFT END');
  });

  it("K-2's viewport is a cabinet job the worker sends to the lazy module", async () => {
    const input = jobInput();
    expect(input.cabinet).toBe(true);
    expect(input.elevation).toEqual({ walls: [] });
    expect(() => sheetJob(input)).toThrow('sheet_cabinet_lazy');
    expect(await runSheetJob(input)).toEqual(cabinetSheetJob(input));
  });

  for (const [name, objects] of [
    ['sample kitchen', MODEL],
    ['peninsula', peninsulaModel()],
  ] as const)
    it(`the PDF page prints the lists the preview draws (${name}), dimension text searchable`, async () => {
      const input = jobInput(objects);
      const preview = cabinetElevationViewportLists(
        input.objects,
        input.level,
        input.view,
        input.area,
        input.scale,
      );
      const page = (await setPages(objects)).pages.get(K2)!;
      expect(page.viewports.map((v) => v.list)).toEqual(preview.map((c) => c.list));
      expect(page.viewports.map((v) => v.area)).toEqual(preview.map((c) => c.area));
      const shown = [
        ...new Set(preview.flatMap((c) => c.list.items.map((i) => lower(i.objectId)))),
      ].sort();
      expect(cabinetSheetJob(input).shown.map(lower).sort()).toEqual(shown);

      const bytes = await writePdf({
        size: defaultSheetSetData('permit').size,
        title: K2,
        bookmarks: false,
        sheets: [{ ...page, stampAreas: false }],
      } as never);
      const pdf = await getDocument({
        data: new Uint8Array(bytes),
        disableFontFace: true,
        useSystemFonts: false,
      }).promise;
      const content = await (await pdf.getPage(1)).getTextContent();
      const strings = (content.items as { str?: string }[]).flatMap((i) =>
        typeof i.str === 'string' ? [i.str.trim()] : [],
      );
      for (const t of [`2' 10 1/2"`, `3' 0"`, `2' 6"`, `7' 0"`]) expect(strings).toContain(t);
    });

  it("the A-3 Elevations sheet is unchanged: it still prints the floor's elevations", async () => {
    const [input] = sheetJobInputs(request(MODEL, 'A-3'));
    expect(input!.cabinet).toBeUndefined();
    const page = (await setPages()).pages.get('A-3')!;
    const lists = elevationViewportLists(
      input!.objects,
      input!.level,
      input!.view,
      [],
      input!.area,
      input!.scale,
    );
    expect(page.viewports.slice(0, lists.length).map((v) => v.list)).toEqual(
      lists.map((c) => c.list),
    );
  });
});

describe('EZD-3081: the Sheets screen offers no Add elevation walls on K-2', () => {
  it('K-2 lists no addable wall while A-3 still lists the walls it does not draw', async () => {
    const store = createModelStore({
      objects: new Map(MODEL.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data }])) as never,
    });
    const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
    const summary = {
      id: null,
      kind: 'permit',
      size: defaultSheetSetData('permit').size,
      keyPlacement: 'every_sheet',
      lastIssuedVersionId: null,
      sheets: defaultSheetSet([]),
    };
    const fetchSets = async () => new Response(JSON.stringify({ sets: [summary] }), { status: 200 });
    const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A-3');
    await flush();
    expect(screen.get().elevationWalls.length).toBeGreaterThan(0);
    screen.open(K2);
    await flush();
    expect(screen.get().viewports.map((v) => v.kind)).toEqual(['elevation']);
    expect(screen.get().elevationWalls).toEqual([]);
    expect(screen.addElevation(WEST.id)).toBe(false);
  });
});

const flush = () => new Promise((r) => setTimeout(r, 0));

// A stub that answers every read with no rows (no company Defaults, no catalog), as k1.test.ts.
function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}
