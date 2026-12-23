// EZD-3116 (AC-EZD-3116-1..4): the check markers layer. Markup through renderToStaticMarkup (the unit project has no
// DOM); placement through bindMarkerWrites with stand-in elements and a stand-in plan handle, as PreviewLayer's tests
// do. Expected places: the receptacle at (30, 0) on its wall (check-markers.test.ts), the room at (30, 48); the
// stand-in handle maps model (x, y) to region (2x + 100, 500 - 2y).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  type CheckResult,
  type Point,
} from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { F1, uid } from '../tools/test-utils/fixtures';
import type { PlanView } from './view';
import {
  bindMarkerWrites,
  CheckMarkers,
  markerTransform,
  type CheckMarkersProps,
} from './CheckMarkers';

const WALL = uid(0x3116_11);
const RECEPTACLE = uid(0x3116_12);
const ROOM = uid(0x3116_13);
const TOILET = uid(0x3116_14);

const v = (type: string, data: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data,
});
const wall = (() => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: F1,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall fixture');
  return v('wall', made.data as unknown as Record<string, unknown>);
})();
const makeStore = () =>
  createModelStore({
    objects: new Map<string, ObjectValue>([
      [F1, v('floor', { name: 'Floor 1', order: 1 })],
      [WALL, wall],
      [
        RECEPTACLE,
        v('device', {
          geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset: 30, height: 16 } },
          status: 'new',
          level: F1,
          attributes: { kind: 'receptacle_duplex' },
        }),
      ],
      [
        ROOM,
        v('room', {
          geometry: {
            boundary: [
              { x: 0, y: 0 },
              { x: 60, y: 0 },
              { x: 60, y: 96 },
              { x: 0, y: 96 },
            ],
          },
          status: 'new',
          level: F1,
          attributes: { name: 'Bath 2' },
        }),
      ],
      [
        TOILET,
        v('fixture', {
          geometry: { center: { x: 14.5, y: 82 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: F1,
          attributes: { kind: 'toilet', width: 20, depth: 28 },
        }),
      ],
    ]),
  });

const result = (ruleId: string, objectId: string, status: CheckResult['status']): CheckResult => ({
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
});

const RUN: CheckResult[] = [
  result('E-001', RECEPTACLE, 'fail'),
  result('E-002', RECEPTACLE, 'fail'),
  result('R-001', ROOM, 'fail'),
  result('P-001', TOILET, 'cannot_check'),
  result('P-002', TOILET, 'reminder'),
];

const NAMES: Record<string, string> = {
  [RECEPTACLE]: 'Receptacle duplex',
  [ROOM]: 'Bath 2',
  [TOILET]: 'Toilet',
};
const objectName = (id: string) => NAMES[id] ?? null;

const toScreen = (p: Point): Point => ({ x: 2 * p.x + 100, y: 500 - 2 * p.y });

function fakeHandle(drawn: (id: string) => boolean = () => true) {
  const camera: Array<(view: PlanView) => void> = [];
  const drawnListeners: Array<() => void> = [];
  let shift = 0;
  const handle: CheckMarkersProps['handle'] = {
    modelToScreen: (p) => {
      const s = toScreen(p);
      return { x: s.x + shift, y: s.y };
    },
    onCameraChange(fn) {
      camera.push(fn);
      return () => camera.splice(camera.indexOf(fn), 1);
    },
    drawnBounds: (id) => (drawn(id) ? { minX: 0, minY: 0, maxX: 1, maxY: 1 } : null),
    onDrawn(fn) {
      drawnListeners.push(fn);
      return () => drawnListeners.splice(drawnListeners.indexOf(fn), 1);
    },
  };
  return {
    handle,
    pan(dx: number) {
      shift += dx;
      for (const fn of [...camera]) fn({ x: 0, y: 0, ppi: 2 });
    },
    redrawn() {
      for (const fn of [...drawnListeners]) fn();
    },
    listeners: () => camera.length + drawnListeners.length,
  };
}

function render(node: ReactElement): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );
}

const markersIn = (html: string) =>
  [...html.matchAll(/<span[^>]*data-testid="check-marker"[^>]*>/g)].map((m) => ({
    id: /data-object-id="([^"]+)"/.exec(m[0])?.[1],
    label: /aria-label="([^"]+)"/.exec(m[0])?.[1],
    role: /role="([^"]+)"/.exec(m[0])?.[1],
  }));

const el = () => ({ style: { transform: '' }, hidden: true });

describe('EZD-3116 the check markers layer', () => {
  it('AC-EZD-3116-1, -3: two markers, each named for its object and its count of warnings', () => {
    const store = makeStore();
    const html = render(
      <CheckMarkers
        results={RUN}
        store={store}
        handle={fakeHandle().handle}
        objectName={objectName}
      />,
    );
    expect(markersIn(html)).toEqual([
      { id: RECEPTACLE, label: 'Receptacle duplex: 2 warnings', role: 'img' },
      { id: ROOM, label: 'Bath 2: 1 warning', role: 'img' },
    ]);
  });

  it('AC-EZD-3116-2: after an edit the markers stay; a deleted object loses its marker; a run with no failures shows none', () => {
    const store = makeStore();
    const handle = fakeHandle().handle;
    // An edit to the room (the pill now reads "Check not run"): both markers stay.
    store.applyEdit([
      {
        id: ROOM,
        value: {
          ...store.getState().objects.get(ROOM)!,
          data: { ...store.getState().objects.get(ROOM)!.data, status: 'existing' },
        },
      },
    ]);
    let html = render(
      <CheckMarkers results={RUN} store={store} handle={handle} objectName={objectName} />,
    );
    expect(markersIn(html).map((m) => m.id)).toEqual([RECEPTACLE, ROOM]);
    store.applyEdit([{ id: RECEPTACLE, value: null }]);
    html = render(
      <CheckMarkers results={RUN} store={store} handle={handle} objectName={objectName} />,
    );
    expect(markersIn(html).map((m) => m.id)).toEqual([ROOM]);
    html = render(
      <CheckMarkers
        results={[result('P-001', TOILET, 'cannot_check'), result('P-002', TOILET, 'reminder')]}
        store={store}
        handle={handle}
        objectName={objectName}
      />,
    );
    expect(markersIn(html)).toEqual([]);
    expect(html).not.toContain('check-markers');
  });

  it('AC-EZD-3116-1: placed at the receptacle on its wall and on the room; a pan moves them without a new place worked out', () => {
    const store = makeStore();
    const fake = fakeHandle();
    const els = new Map([
      [RECEPTACLE, el()],
      [ROOM, el()],
    ]);
    const off = bindMarkerWrites(fake.handle, store, els);
    expect(els.get(RECEPTACLE)).toEqual({
      hidden: false,
      style: { transform: markerTransform(160, 500) },
    });
    expect(els.get(ROOM)).toEqual({
      hidden: false,
      style: { transform: markerTransform(160, 404) },
    });
    fake.pan(40);
    expect(els.get(RECEPTACLE)!.style.transform).toBe(markerTransform(200, 500));
    expect(els.get(ROOM)!.style.transform).toBe(markerTransform(200, 404));
    off();
    expect(fake.listeners()).toBe(0);
  });

  it('a marker on an object the plan draws nothing of (another floor, a hidden phase) is hidden', () => {
    const store = makeStore();
    const fake = fakeHandle((id) => id !== ROOM);
    const els = new Map([
      [RECEPTACLE, el()],
      [ROOM, el()],
    ]);
    bindMarkerWrites(fake.handle, store, els);
    expect(els.get(RECEPTACLE)!.hidden).toBe(false);
    expect(els.get(ROOM)!.hidden).toBe(true);
  });

  it('a moved wall moves its receptacle marker on the next drawing list', () => {
    const store = makeStore();
    const fake = fakeHandle();
    const els = new Map([[RECEPTACLE, el()]]);
    bindMarkerWrites(fake.handle, store, els);
    const made = createWallData({
      start: { x: 0, y: 0 },
      end: { x: 0, y: 120 },
      level: F1,
      thicknessSide: 'right',
    });
    if (!made.ok) throw new Error('wall fixture');
    store.applyEdit([
      { id: WALL, value: v('wall', made.data as unknown as Record<string, unknown>) },
    ]);
    fake.redrawn();
    // (0, 30) on screen: (100, 440).
    expect(els.get(RECEPTACLE)!.style.transform).toBe(markerTransform(100, 440));
  });

  it('AC-EZD-3116-3: drawing and placing the markers changes no model and adds no undo step', () => {
    const store = makeStore();
    const before = store.getState();
    const fake = fakeHandle();
    render(
      <CheckMarkers results={RUN} store={store} handle={fake.handle} objectName={objectName} />,
    );
    const els = new Map([
      [RECEPTACLE, el()],
      [ROOM, el()],
    ]);
    const off = bindMarkerWrites(fake.handle, store, els);
    fake.pan(25);
    fake.redrawn();
    off();
    expect(store.getState()).toBe(before);
    expect(store.getState().objects).toBe(before.objects);
    expect(store.getState().past).toHaveLength(0);
  });
});
