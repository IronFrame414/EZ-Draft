// EZD-3117 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan, Elevation
// and 3D"; audit decision "Code checks (reversal 7)"; AC-EZD-3117-1, -3): the check markers on the Elevation screen.
// Expected values from the sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the north wall runs west
// to east with the room on its right face (not mirrored, EZD-3016), and its first GFCI receptacle is 8.75" from its
// west inside end at 42" to centre; the west wall holds a switch and two receptacles and no marked item. A marker
// stands at its item's offset for the viewer and true height (the spec's "at its offset and true height").
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  parseStoredObject,
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  type CheckResult,
  type ModelObject,
} from '@ezdraft/geometry';
import { elevationFaces, faceCabinets, faceDevices } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState, type ModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { createFeaturePage, type FeaturePage } from '../../editor/shared/feature-page';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { elevationMarkers } from './check-markers';
import { ElevationPart } from './ElevationView';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;

// One check result, as the run reports it (engine.ts CheckResult).
function result(
  ruleId: string,
  objectId: string,
  status: CheckResult['status'],
  o: Partial<CheckResult> = {},
): CheckResult {
  return {
    ruleId,
    code: 'NEC',
    edition: '2020',
    section: null,
    url: null,
    type: status === 'reminder' ? 'reminder' : status === 'cannot_check' ? 'needs_data' : 'automatic',
    status,
    severity: 'warning',
    objectId,
    objectType: 'device',
    unverified: false,
    ...o,
  };
}
const office = catalogFor('office', 'en');
const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const slice = Object.fromEntries(
  Object.entries(office).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

type Wall = { geometry: { start: { x: number; y: number }; end: { x: number; y: number } }; status: string };
type Host = { kind: string; wallId: string; offset: number; height: number };

function kitchen() {
  const stored = sampleKitchenModel();
  const store = createModelStore({
    objects: new Map(
      stored.map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const wallWhere = (test: (g: Wall['geometry']) => boolean) =>
    stored.find((o) => o.type === 'wall' && (o.data as Wall).status !== 'demo' && test((o.data as Wall).geometry))!.id;
  const north = wallWhere((g) => g.start.y === D && g.end.y === D);
  const west = wallWhere((g) => g.start.x === 0 && g.end.x === 0);
  const demoWall = stored.find((o) => o.type === 'wall' && (o.data as Wall).status === 'demo')!.id;
  const hostOf = (id: string) =>
    (stored.find((o) => o.id === id)!.data as { geometry: { host?: Host } }).geometry.host;
  const onWall = (wallId: string) =>
    stored.filter((o) => o.type === 'device' && hostOf(o.id)?.wallId === wallId).map((o) => o.id);
  // The north wall's receptacle 8.75" from its west end (the sample kitchen's first GFCI).
  const receptacle = onWall(north).find((id) => hostOf(id)!.offset === 8.75)!;
  const room = stored.find((o) => o.type === 'room')!.id;
  return { store, north, west, demoWall, receptacle, room, onWall };
}

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

function canvas(
  store: ModelStore,
  page: FeaturePage,
  modelLayers: ModelLayerState = createModelLayerState(),
): string {
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  layers.attachModelLayers(modelLayers, () => store.getState().objects);
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: createFloorView(),
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: { controllers: { routed: store, layers }, bindings: DEFAULT_BINDINGS } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={{ ...slice, 'office.ceiling.device.chooser': office['office.ceiling.device.chooser'] } as never}>
      <ElevationPart part="canvas" ctx={ctx} />
    </MessagesProvider>,
  );
}

const markersIn = (html: string) =>
  [...html.matchAll(/<g data-testid="check-marker" data-object-id="([^"]+)" data-count="(\d+)" data-x="([^"]+)" data-y="([^"]+)"/g)].map(
    (m) => ({ objectId: m[1], count: Number(m[2]), x: Number(m[3]), y: Number(m[4]) }),
  );

const failOn = (k: ReturnType<typeof kitchen>): CheckResult[] => [
  result('NEC-210.8', k.receptacle, 'fail'),
  // A wall and a room marked: neither is an item on a face, so neither draws in elevation.
  result('W-001', k.north, 'fail', { objectType: 'wall' }),
  result('R-001', k.room, 'fail', { objectType: 'room' }),
  // Not failing: no marker.
  result('E-009', k.onWall(k.west)[0]!, 'cannot_check', { need: 'height' }),
];

describe('EZD-3117 AC-EZD-3117-1: a failing receptacle on the north wall marks the north elevation only', () => {
  it('the north elevation draws one marker at the receptacle\'s offset (8.75") and height (42"); the west draws none', () => {
    const k = kitchen();
    const page = createFeaturePage('elevation');
    page.checkResults.set(failOn(k));
    page.elevationFace.set({ wallId: k.north, side: 'right' });
    const north = canvas(k.store, page);
    expect(north).toContain(`data-wall-id="${k.north}"`);
    expect(markersIn(north)).toEqual([{ objectId: k.receptacle, count: 1, x: 8.75, y: 42 }]);
    page.elevationFace.set({ wallId: k.west, side: 'right' });
    const west = canvas(k.store, page);
    expect(west).toContain(`data-wall-id="${k.west}"`);
    expect(markersIn(west)).toEqual([]);
    expect(west).not.toContain('data-testid="check-markers"');
  });

  it('two failing rules on the receptacle make one marker with a count of 2', () => {
    const k = kitchen();
    const page = createFeaturePage('elevation');
    page.checkResults.set([...failOn(k), result('NEC-406.4', k.receptacle, 'fail')]);
    page.elevationFace.set({ wallId: k.north, side: 'right' });
    expect(markersIn(canvas(k.store, page))).toEqual([{ objectId: k.receptacle, count: 2, x: 8.75, y: 42 }]);
  });

  it('the marker is kept after an edit and moves with its item; a deleted item loses it', () => {
    const k = kitchen();
    const page = createFeaturePage('elevation');
    page.checkResults.set(failOn(k));
    page.elevationFace.set({ wallId: k.north, side: 'right' });
    const v = k.store.getState().objects.get(k.receptacle)!;
    const g = v.data.geometry as { host: Host };
    k.store.applyEdit([
      { id: k.receptacle, value: { ...v, data: { ...v.data, geometry: { ...g, host: { ...g.host, offset: 20 } } } } },
    ]);
    expect(markersIn(canvas(k.store, page))).toEqual([{ objectId: k.receptacle, count: 1, x: 20, y: 42 }]);
    k.store.applyEdit([{ id: k.receptacle, value: null }]);
    expect(markersIn(canvas(k.store, page))).toEqual([]);
  });

  it('a marked item on a hidden layer draws no marker (the item is not drawn)', () => {
    const k = kitchen();
    const page = createFeaturePage('elevation');
    page.checkResults.set(failOn(k));
    page.elevationFace.set({ wallId: k.north, side: 'right' });
    const layers = createModelLayerState();
    layers.set('electrical', { visible: false });
    expect(markersIn(canvas(k.store, page, layers))).toEqual([]);
  });
});

describe('EZD-3117 AC-EZD-3117-3: a new run with no failures removes the Elevation markers', () => {
  it('a run with only cannot-check and checklist results (passing rules report nothing) draws no marker, nor does no run', () => {
    const k = kitchen();
    const page = createFeaturePage('elevation');
    page.elevationFace.set({ wallId: k.north, side: 'right' });
    page.checkResults.set(failOn(k));
    expect(markersIn(canvas(k.store, page))).toHaveLength(1);
    page.checkResults.set([
      result('E-009', k.receptacle, 'cannot_check', { need: 'height' }),
      result('C-001', k.receptacle, 'reminder'),
    ]);
    const after = canvas(k.store, page);
    expect(markersIn(after)).toEqual([]);
    expect(after).not.toContain('check-marker');
    page.checkResults.set(null);
    expect(canvas(k.store, page)).not.toContain('check-marker');
  });
});

describe('EZD-3117 elevationMarkers', () => {
  it('a marked cabinet on the face stands at its box\'s middle; a wall, a room or an item on another face has none', () => {
    const k = kitchen();
    const model = parsed(k.store);
    const level = model.find((o) => o.type === 'floor')!.id;
    const face = elevationFaces(model, level).find((f) => f.wallId === k.north)!;
    const devices = faceDevices(model, face);
    const cabinets = faceCabinets(model, face).cabinets;
    const b18 = cabinets.find((c) => c.code === 'B18')!;
    expect(b18).toBeDefined();
    const westDevice = k.onWall(k.west)[0]!;
    const marks = elevationMarkers(
      [
        result('K-001', b18.objectId, 'fail', { objectType: b18.objectType }),
        result('W-001', k.north, 'fail', { objectType: 'wall' }),
        result('R-001', k.room, 'fail', { objectType: 'room' }),
        result('E-001', westDevice, 'fail'),
      ],
      devices,
      cabinets,
      () => true,
    );
    // B18 at 0-18 along the north wall, from the floor to its 34 1/2" box top (EZD-3045).
    expect(marks).toEqual([{ objectId: b18.objectId, count: 1, x: 9, y: 34.5 / 2 }]);
  });
});
