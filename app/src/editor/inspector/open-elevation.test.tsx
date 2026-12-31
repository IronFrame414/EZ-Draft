// EZD-3055 (AC-EZD-3055-1 to -4; 2.5D build spec "UI requirements > Behavior": "one click from any selected item to its
// elevation"; "Inspector fields", Wall: "open elevation"): the face each selected item opens (elevationTargetOf), the
// Open elevation button in the inspector, and openElevationAt. Model: the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts): the room is on the north and west walls' right faces and the east
// and south walls' left faces; the window is on the north wall; the north wall run's boxes stand on its right face; the
// island run's boxes are hosted on the run; the four recessed lights are ceiling hosted. A second room laid north of the
// north wall makes it a wall between two rooms (its left face bounds that room). Expected faces: the fixture and the
// ticket's rules, never the code.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject, type StoredObject } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { elevationFaces, runSideFaces } from '@ezdraft/geometry/elevations';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { createFeaturePage, type ElevationFaceRef, type FeaturePage } from '../shared/feature-page';
import { elevationTargetOf } from './elevation-target';
import { InspectorPanel } from './InspectorPanel';
import { loadFaceLists, openElevationAt } from './OpenElevation';

const W = 145.5;
const D = 169.5;

type Data = Record<string, unknown>;
const geometryOf = (o: StoredObject) => (o.data as Data).geometry as Data;

function kitchen(extra: StoredObject[] = []) {
  const stored = [...sampleKitchenModel(), ...extra];
  const level = stored.find((o) => o.type === 'floor')!.id;
  const wallAt = (sx: number, sy: number, ex: number, ey: number) =>
    stored.find((o) => {
      if (o.type !== 'wall') return false;
      const g = geometryOf(o) as { start: { x: number; y: number }; end: { x: number; y: number } };
      return g.start.x === sx && g.start.y === sy && g.end.x === ex && g.end.y === ey;
    })!.id;
  const north = wallAt(0, D, W, D);
  const east = wallAt(W, 0, W, D);
  const of = (type: string, pred: (o: StoredObject) => boolean = () => true) =>
    stored.filter((o) => o.type === type && pred(o));
  const hostOf = (o: StoredObject) => geometryOf(o).host as Data | undefined;
  const window = of('opening', (o) => (o.data as { attributes: { kind: string } }).attributes.kind === 'window')[0]!;
  const northBox = of('cabinet_box', (o) => hostOf(o)?.wallId === north)[0]!;
  const islandBox = of('cabinet_box', (o) => hostOf(o)?.kind === 'run')[0]!;
  const islandRun = of('cabinet_run', (o) => (o.data as { attributes: { kind?: string } }).attributes.kind === 'island')[0]!;
  const northReceptacle = of('device', (o) => hostOf(o)?.wallId === north)[0]!;
  const eastReceptacle = of('device', (o) => hostOf(o)?.wallId === east)[0]!;
  const ceilingLight = of('device', (o) => hostOf(o)?.kind === 'ceiling')[0]!;
  const room = of('room')[0]!;
  const model: ModelObject[] = stored.flatMap((o) => {
    const r = parseStoredObject(o);
    return r.ok ? [r.object] : [];
  });
  return { stored, model, level, north, east, window, northBox, islandBox, islandRun, northReceptacle, eastReceptacle, ceilingLight, room };
}

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// A second room just north of the north wall (its 4 1/2" thickness lies north of y = D).
function roomNorth(level: string): StoredObject {
  const base = sampleKitchenModel().find((o) => o.type === 'room')!;
  const data = structuredClone(base.data) as Data & { attributes: Data };
  data.level = level;
  data.geometry = {
    boundary: [
      { x: 0, y: D + 4.5 },
      { x: W, y: D + 4.5 },
      { x: W, y: D + 120 },
      { x: 0, y: D + 120 },
    ],
  };
  data.attributes = { ...data.attributes, name: 'Dining' };
  return { id: uuid(9001), type: 'room', schema_version: base.schema_version, data };
}

// A device made from a sample kitchen device with another host.
function deviceWith(k: ReturnType<typeof kitchen>, n: number, host: Data): StoredObject {
  const data = structuredClone(k.northReceptacle.data) as Data;
  data.geometry = { ...(data.geometry as Data), host };
  return { id: uuid(n), type: 'device', schema_version: k.northReceptacle.schema_version, data };
}

const target = (k: { model: ModelObject[]; level: string }, id: string) =>
  elevationTargetOf({ elevationFaces, runSideFaces }, k.model, k.level, id);

describe('EZD-3055 the face a selected item opens', () => {
  it('AC-EZD-3055-1: the north wall opens its one inside face, the right (the room is on it)', () => {
    const k = kitchen();
    expect(target(k, k.north)).toEqual({ wallId: k.north, side: 'right' });
    // The east wall's room is on its left face.
    expect(target(k, k.east)).toEqual({ wallId: k.east, side: 'left' });
  });

  it('AC-EZD-3055-2: the window, a north-wall cabinet and a north-wall receptacle open the north face', () => {
    const k = kitchen();
    const northFace: ElevationFaceRef = { wallId: k.north, side: 'right' };
    expect(target(k, k.window.id)).toEqual(northFace);
    expect(target(k, k.northBox.id)).toEqual(northFace);
    expect(target(k, k.northReceptacle.id)).toEqual(northFace);
    // Ids are matched without case.
    expect(target(k, k.northReceptacle.id.toUpperCase())).toEqual(northFace);
    // A receptacle on the east wall opens the east face, not the first one.
    expect(target(k, k.eastReceptacle.id)).toEqual({ wallId: k.east, side: 'left' });
  });

  it('AC-EZD-3055-3: on a wall between two rooms, a cabinet on its right face opens the right; the wall and its window the left', () => {
    const base = kitchen();
    const k = kitchen([roomNorth(base.level)]);
    expect(target(k, k.northBox.id)).toEqual({ wallId: k.north, side: 'right' });
    expect(target(k, k.northReceptacle.id)).toEqual({ wallId: k.north, side: 'right' });
    expect(target(k, k.north)).toEqual({ wallId: k.north, side: 'left' });
    expect(target(k, k.window.id)).toEqual({ wallId: k.north, side: 'left' });
  });

  it('an island cabinet opens its run front; a run-side device opens its side', () => {
    const base = kitchen();
    const back = deviceWith(base, 9100, {
      kind: 'run_side',
      runId: base.islandRun.id,
      side: 'back',
      offset: 12,
      height: 42,
    });
    const k = kitchen([back]);
    expect(target(k, k.islandBox.id)).toEqual({ runId: k.islandRun.id, side: 'front' });
    expect(target(k, back.id)).toEqual({ runId: k.islandRun.id, side: 'back' });
  });

  it('AC-EZD-3055-4: a ceiling light, a floor receptacle and a room have no elevation', () => {
    const base = kitchen();
    const floor = deviceWith(base, 9200, { kind: 'floor' });
    const k = kitchen([floor]);
    expect(target(k, k.ceilingLight.id)).toBeNull();
    expect(target(k, floor.id)).toBeNull();
    expect(target(k, k.room.id)).toBeNull();
    expect(target(k, uuid(9999))).toBeNull();
  });
});

function render(stored: StoredObject[], ids: string[], elevationPage?: FeaturePage) {
  const objects: Objects = new Map(
    stored.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Data }]),
  );
  const store = createModelStore({ objects });
  const ui = { ids, selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel
        store={store}
        selection={selection}
        canEdit
        drawing={null}
        {...(elevationPage === undefined ? {} : { elevationPage })}
      />
    </MessagesProvider>,
  );
}

describe('EZD-3055 the Open elevation button', () => {
  // The button loads the face lists on first use; static markup draws no effect, so they are loaded first.
  beforeAll(async () => {
    await loadFaceLists();
  });
  const open = createFeaturePage();

  it('AC-EZD-3055-1, -4: a selected wall, window, cabinet or receptacle shows a real button labelled Open elevation', () => {
    const k = kitchen();
    for (const id of [k.north, k.window.id, k.northBox.id, k.northReceptacle.id, k.islandBox.id]) {
      const html = render(k.stored, [id], open);
      const button = elements(html, 'inspector-open-elevation');
      expect(button, id).toHaveLength(1);
      expect(button[0]!.tag).toBe('button');
      expect(attr(button[0]!.attrs, 'type')).toBe('button');
      expect(textOf(button[0]!.inner)).toBe('Open elevation');
    }
  });

  it('AC-EZD-3055-4: a ceiling light, a floor receptacle or a room shows no button', () => {
    const base = kitchen();
    const floor = deviceWith(base, 9200, { kind: 'floor' });
    const k = kitchen([floor]);
    for (const id of [k.ceilingLight.id, floor.id, k.room.id]) {
      const html = render(k.stored, [id], open);
      expect(elements(html, 'inspector').length, id).toBeGreaterThan(0);
      expect(elements(html, 'inspector-open-elevation'), id).toHaveLength(0);
    }
  });

  it('shows no button without the way to open it, nor for two items selected', () => {
    const k = kitchen();
    expect(elements(render(k.stored, [k.north]), 'inspector-open-elevation')).toHaveLength(0);
    expect(
      elements(render(k.stored, [k.north, k.east], open), 'inspector-open-elevation'),
    ).toHaveLength(0);
  });
});

describe('EZD-3055 openElevationAt', () => {
  it('holds the face, tells the tab press and chooses the Elevation screen', () => {
    const page = createFeaturePage();
    const pressed: string[] = [];
    page.viewPressed.add((v) => pressed.push(v));
    const face: ElevationFaceRef = { runId: uuid(1), side: 'front' };
    openElevationAt(page, face);
    expect(page.elevationFace.get()).toEqual(face);
    expect(pressed).toEqual(['elevation']);
    expect(page.view.get()).toBe('elevation');
  });
});
