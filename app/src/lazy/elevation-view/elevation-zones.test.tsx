// EZD-3132 (AC-EZD-3132-1, -2, -4; 2.5D build spec "Selections and materials > Wall zones"; ticket spec_ref "Add a Zones
// tool to the elevation view that draws the face's bands ... as horizontal lines with each zone's selection name and
// area"): the Elevation canvas's zones, the Zones tool's rail button, card and keys (node environment, static markup).
// The pointer drag, the keys on the page and the Material section opening are e2e/elevation-zones.spec.ts.
// Expected values: the AC rows (bands at 36" and 48"; a drag past the 48" line stops at 47") and the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts): the east wall, (145 1/2, 0) to (145 1/2, 169 1/2), 96" high, has no
// openings, so a band from a to b inches is 169 1/2 x (b - a) / 144 SF: 0-36 is 42.375 (42.4), 36-96 is 70.625 (70.6),
// 36-48 is 14.125 (14.1) and 48-96 is 56.5 (56.5).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';
import { elevationFaces } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createSurfaceSetting } from '../../editor/ceiling/surface';
import { addBand, bandLines, clampBandTop } from '../../editor/elevation/zone-edit';
import { focusZone, zoneFocusOf } from '../../editor/elevation/zone-focus';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { createFloorView } from '../../editor/floors/floors';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { editorRail } from '../../editor/selection/selection-controller';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { DrawingRail, type RailScreen } from '../../editor/tools/DrawingRail';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { MessagesProvider, useT } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { ELEVATION_ZONES_RAIL_TOOL, elevationRail } from './elevation-rail';
import { zoneAreaText, zoneKeyAction, zoneLabel, zoneSlotKey } from './elevation-zones';
import { ElevationInspector, ElevationPart } from './ElevationView';
import { readSelectionNames, useZoneEditor, type ZoneEditor } from './use-zone-editor';

const EAST = '5a3d0000-0000-4000-8000-000000000004';
const SEL = 'a0000000-0000-4000-8000-0000000000a1';
const office = catalogFor('office', 'en');
const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const slice = Object.fromEntries(Object.entries(office).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))));

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

function kitchen() {
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const model = parsed(store);
  const level = model.find((o) => o.type === 'floor')!.id;
  const east = elevationFaces(model, level).find((f) => f.wallId === EAST)!;
  let n = 0;
  const add = (text: string) => {
    const r = addBand(store.getState().objects, EAST, east.side, text, () => `b0000000-0000-4000-8000-00000000000${++n}`);
    if (!r.ok) throw new Error(r.message);
    store.applyEdit([r.change]);
  };
  return { store, east, add };
}

function canvas(k: ReturnType<typeof kitchen>, opts: { zonesOn?: boolean; mayEdit?: boolean } = {}): string {
  const page = createFeaturePage('elevation');
  page.elevationFace.set({ wallId: EAST, side: k.east.side });
  if (opts.zonesOn === true) page.elevationTool.set({ on: true, kind: 'receptacle_duplex', tool: 'zones' });
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  const objects = k.store.getState().objects;
  layers.attachModelLayers(createModelLayerState(), () => objects);
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: createFloorView(),
    mayEdit: opts.mayEdit ?? true,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: { controllers: { routed: k.store, layers }, bindings: DEFAULT_BINDINGS } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={slice as never}>
      <ElevationPart part="canvas" ctx={ctx} />
    </MessagesProvider>,
  );
}

const zoneLabels = (html: string) =>
  [...html.matchAll(/data-testid="elevation-zone-label"[^>]*>([^<]*)</g)].map((m) => m[1]!.replace(/&quot;/g, '"'));
const lineTops = (html: string) =>
  [...html.matchAll(/data-testid="elevation-band-line" data-band-id="[^"]*" data-top="([^"]*)"/g)].map((m) => Number(m[1]));

describe('EZD-3132 the zones on a wall elevation', () => {
  it('AC-EZD-3132-1: after a band at 36" the face shows two zones split at 36", after one at 48" three, each with its area', () => {
    const k = kitchen();
    // A face with no bands and no area zone draws no zones.
    expect(canvas(k)).not.toContain('data-testid="elevation-zones"');
    k.add(`3'`);
    let html = canvas(k);
    expect(lineTops(html)).toEqual([36]);
    expect(zoneLabels(html)).toEqual(['Neutral · 42.4 SF', 'Neutral · 70.6 SF']);
    k.add(`4'`);
    html = canvas(k);
    expect(lineTops(html)).toEqual([36, 48]);
    expect(zoneLabels(html)).toEqual(['Neutral · 42.4 SF', 'Neutral · 14.1 SF', 'Neutral · 56.5 SF']);
    const bottoms = [...html.matchAll(/data-testid="elevation-zone" data-kind="band"[^>]*data-bottom="([^"]*)" data-top="([^"]*)"/g)].map(
      (m) => [Number(m[1]), Number(m[2])],
    );
    expect(bottoms).toEqual([
      [0, 36],
      [36, 48],
      [48, 96],
    ]);
  });

  it("a zone's label names its selection once the project's selections are read, and shows the area alone until then", () => {
    const Probe = ({ name }: { name: string | null | undefined }): ReactElement => {
      const t = useT();
      return <>{zoneLabel(t, { selectionId: SEL, netAreaSqFt: 14.125 }, () => name)}</>;
    };
    const say = (name: string | null | undefined) =>
      renderToStaticMarkup(
        <MessagesProvider language="en" messages={slice as never}>
          <Probe name={name} />
        </MessagesProvider>,
      ).replace(/^<div[^>]*>|<\/div>$/g, '');
    expect(say('Subway white')).toBe('Subway white · 14.1 SF');
    // A selection that is gone reads Neutral, as the Material section reads it.
    expect(say(null)).toBe('Neutral · 14.1 SF');
    expect(say(undefined)).toBe('14.1 SF');
    expect(zoneAreaText(42.375)).toBe('42.4');
    expect(zoneAreaText(70.625)).toBe('70.6');
    expect(zoneAreaText(56.5)).toBe('56.5');
  });

  it("AC-EZD-3132-2: a drag moves the line in whole inches and stops 1\" short of the line above", () => {
    const k = kitchen();
    k.add('36');
    k.add('48');
    const line = bandLines(k.store.getState().objects, EAST, k.east.side)[0]!;
    // The drag's top is the start top plus the pointer's rise, in whole inches, held inside the line's room.
    expect(clampBandTop(line, 36 + 3.4)).toBe(39);
    expect(clampBandTop(line, 36 + 20.3)).toBe(47);
    expect(clampBandTop(line, 36 - 50)).toBe(1);
  });

  it('a zone with a band has the Material slot of that band; the one zone of a bare face has none', () => {
    expect(zoneSlotKey({ bandId: 'b1', areaId: null }, 'left')).toBe('faces.left.b1');
    expect(zoneSlotKey({ bandId: null, areaId: 'a1' }, 'right')).toBe('faceAreas.right.a1');
    expect(zoneSlotKey({ bandId: null, areaId: null }, 'left')).toBeNull();
  });

  it('a zone picked on the drawing reaches the inspector as the Material focus of the wall', () => {
    const page = createFeaturePage('elevation');
    const store = zoneFocusOf(page);
    expect(zoneFocusOf(page)).toBe(store);
    focusZone(store, EAST, 'faces.left.b1');
    expect(store.get()).toEqual({ wallId: EAST, key: 'faces.left.b1', seq: 1 });
    focusZone(store, EAST, 'faces.left.b1');
    expect(store.get()?.seq).toBe(2);
    let got: { get(): unknown } | undefined;
    const Panel = (props: { materialFocus?: { get(): unknown } }) => {
      got = props.materialFocus;
      return null;
    };
    const ctx = {
      mayEdit: true,
      page,
      projectId: 'p',
      floors: createFloorView(),
      ready: { session: { store: null }, controllers: { selection: null } },
    } as unknown as EditorFeatureContext;
    renderToStaticMarkup(<ElevationInspector ctx={ctx} Panel={Panel as never} />);
    expect(got).toBe(store);
    expect(got?.get()).toEqual({ wallId: EAST, key: 'faces.left.b1', seq: 2 });
  });
});

const renderAll = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={office as never}>
      {ui}
    </MessagesProvider>,
  );
const ids = (html: string) => [...html.matchAll(/data-rail-tool="([a-z0-9-]+)"/g)].map((m) => m[1]!);
const button = (html: string, id: string) => new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>`).exec(html)?.[0] ?? '';

function railFor(who: 'edit' | 'view', screen: RailScreen | null) {
  const spec = editorRail({
    editor: 'ready',
    canEdit: who === 'edit',
    canEditModel: who !== 'view',
    canvasFailed: false,
    controllerEnabled: true,
  })!;
  return renderAll(
    <DrawingRail
      drawing={null}
      selection={null}
      rail={{ ...spec, tools: railToolsWithKeys(spec.tools, DEFAULT_BINDINGS) }}
      surface={createSurfaceSetting()}
      check={{ shortcut: 'Shift+C', onRun: () => {} }}
      help={{ shortcut: '?', onOpen: () => {} }}
      bindings={DEFAULT_BINDINGS}
      screen={screen}
    />,
  );
}

const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null, ...over }) as KeyboardEvent;

describe('EZD-3132 the Zones tool', () => {
  it('AC-EZD-3132-4: Zones follows Cabinet on the rail for Edit model, and a member without Edit model has no Zones tool', () => {
    const page = createFeaturePage('elevation');
    const edit = railFor('edit', elevationRail(page, DEFAULT_BINDINGS));
    const shown = ids(edit);
    expect(shown.slice(shown.indexOf('elevation-cabinet'), shown.indexOf('elevation-cabinet') + 2)).toEqual([
      'elevation-cabinet',
      ELEVATION_ZONES_RAIL_TOOL.id,
    ]);
    expect(button(edit, 'elevation-zones')).toContain('aria-label="Zones"');
    expect(ids(railFor('view', elevationRail(page, DEFAULT_BINDINGS)))).not.toContain('elevation-zones');
    // A press turns it on, a second press off.
    expect(elevationRail(page).onSelect('elevation-zones')).toBe(true);
    expect(page.elevationTool.get()).toMatchObject({ on: true, tool: 'zones' });
    expect(elevationRail(page).onSelect('elevation-zones')).toBe(true);
    expect(page.elevationTool.get().on).toBe(false);
  });

  it('AC-EZD-3132-4: with the tool on, the card has labeled Add band, Up, Down and Delete buttons, and the lines take a drag', () => {
    const k = kitchen();
    k.add('36');
    k.add('48');
    const html = canvas(k, { zonesOn: true });
    expect(html).toContain('data-testid="elevation-zones-tool"');
    expect(html).toMatch(/<label[^>]*>Band top<\/label><input[^>]*data-testid="elevation-zones-height"/);
    expect(html).toMatch(/data-testid="elevation-zones-add"[^>]*>Add band</);
    // One row per line, the highest first, each with its named buttons.
    const rows = [...html.matchAll(/data-testid="elevation-zones-choose"[^>]*>([^<]*)</g)].map((m) => m[1]!.replace(/&#x27;/g, "'").replace(/&quot;/g, '"'));
    expect(rows).toEqual([`Line at 4' 0"`, `Line at 3' 0"`]);
    expect(html).toContain('aria-label="Move the line at 3&#x27; 0&quot; up 1&quot;"');
    expect(html).toContain('aria-label="Move the line at 3&#x27; 0&quot; down 1&quot;"');
    expect(html).toContain('aria-label="Delete the line at 3&#x27; 0&quot;"');
    expect([...html.matchAll(/data-testid="elevation-band-handle"/g)]).toHaveLength(2);
    // The Zones tool places nothing.
    expect(html).not.toContain('data-placing');
  });

  it('AC-EZD-3132-4: a member without Edit model sees the zones with no tool', () => {
    const k = kitchen();
    k.add('36');
    const html = canvas(k, { zonesOn: true, mayEdit: false });
    expect(lineTops(html)).toEqual([36]);
    expect(zoneLabels(html)).toEqual(['Neutral · 42.4 SF', 'Neutral · 70.6 SF']);
    expect(html).not.toContain('data-testid="elevation-zones-tool"');
    expect(html).not.toContain('data-testid="elevation-band-handle"');
  });

  it('AC-EZD-3132-4: with a line chosen the arrows move it and Delete removes it; not in a text field or with a modifier', () => {
    expect(zoneKeyAction(key('ArrowUp'), true, 'b1')).toBe('up');
    expect(zoneKeyAction(key('ArrowDown'), true, 'b1')).toBe('down');
    expect(zoneKeyAction(key('Delete'), true, 'b1')).toBe('delete');
    expect(zoneKeyAction(key('Backspace'), true, 'b1')).toBe('delete');
    expect(zoneKeyAction(key('ArrowLeft'), true, 'b1')).toBeNull();
    expect(zoneKeyAction(key('ArrowUp'), true, null)).toBeNull();
    // With no line chosen (a zone with no line picked, so the wall is selected) Delete is still the zone editor's, a
    // no-op, so it never reaches the editor's Delete and removes the wall.
    expect(zoneKeyAction(key('Delete'), true, null)).toBe('delete');
    expect(zoneKeyAction(key('Delete'), false, null)).toBeNull();
    expect(zoneKeyAction(key('Delete', { ctrlKey: true }), true, null)).toBeNull();
    expect(zoneKeyAction(key('ArrowUp'), false, 'b1')).toBeNull();
    expect(zoneKeyAction(key('ArrowUp', { metaKey: true }), true, 'b1')).toBeNull();
    expect(zoneKeyAction(key('ArrowUp', { defaultPrevented: true }), true, 'b1')).toBeNull();
  });

  it('Delete with the Zones tool on and no line chosen is used and leaves the wall and its bands', () => {
    const k = kitchen();
    k.add('36');
    const before = k.store.getState().objects;
    let editor: ZoneEditor | null = null;
    const Probe = (): null => {
      editor = useZoneEditor({
        face: k.east,
        model: parsed(k.store),
        store: k.store,
        selection: null,
        page: null,
        projectId: null,
        editing: true,
        placing: false,
        atPointer: () => null,
      });
      return null;
    };
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={slice as never}>
        <Probe />
      </MessagesProvider>,
    );
    expect(editor!.onKey(key('Delete'))).toBe(true);
    expect(editor!.onKey(key('ArrowUp'))).toBe(false);
    expect(k.store.getState().objects).toBe(before);
    expect(k.store.getState().objects.get(EAST)).toBeDefined();
  });

  it("the labels' names come from one read of the project's selections; a failed read leaves the area alone", async () => {
    const calls: string[] = [];
    const ok = async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ selections: [{ id: SEL.toUpperCase(), name: 'Subway white', kind: 'tile_plank' }] }), { status: 200 });
    };
    const names = await readSelectionNames(ok, 'p1');
    expect(calls).toEqual(['/api/projects/p1/material-selections']);
    expect(names?.get(SEL)).toBe('Subway white');
    expect(await readSelectionNames(async () => new Response('{}', { status: 500 }), 'p1')).toBeNull();
    expect(
      await readSelectionNames(async () => {
        throw new Error('offline');
      }, 'p1'),
    ).toBeNull();
  });
});
