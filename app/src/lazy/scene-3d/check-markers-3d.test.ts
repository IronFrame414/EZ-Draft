// EZD-3117 (2.5D build spec "Code checks > Behavior": "A failing check shows a marker on the item in Plan, Elevation
// and 3D"; ticket: "In 3D a marker draws at each marked object that is visible there; demo items are hidden in 3D so
// they get none. Same life as the plan markers: kept after an edit, removed with the object, replaced by the next
// run"; AC-EZD-3117-2, -3): the check markers in the 3D scene, on the sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts: the north wall's first GFCI receptacle 8.75" from its west inside
// end at 42" to centre; the south wall's west part is demo). A marker stands at the middle of its object's box.
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_KITCHEN_INSIDE_DEPTH, type CheckResult } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { Box3, Vector3, type Mesh } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { checkMarkerTargets } from '../../editor/plan/check-markers';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { attach, type Scene3dOwn } from './index';
import { createScene3d, type Scene3d } from './scene';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;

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

type Wall = { geometry: { start: { x: number; y: number }; end: { x: number; y: number } }; status: string };
type Host = { wallId: string; offset: number; height: number };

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
  const north = stored.find(
    (o) => o.type === 'wall' && (o.data as Wall).geometry.start.y === D && (o.data as Wall).geometry.end.y === D,
  )!.id;
  const hostOf = (id: string) =>
    (stored.find((o) => o.id === id)!.data as { geometry: { host?: Host } }).geometry.host;
  const receptacle = stored.find(
    (o) => o.type === 'device' && hostOf(o.id)?.wallId === north && hostOf(o.id)?.offset === 8.75,
  )!.id;
  const demoWall = stored.find((o) => o.type === 'wall' && (o.data as Wall).status === 'demo')!.id;
  return { store, north, receptacle, demoWall };
}

const centreOf = (scene: Scene3d, id: string) => {
  const c = new Box3().setFromObject(scene.meshOf(id)!).getCenter(new Vector3());
  return { x: c.x, y: c.y, z: c.z };
};

describe('EZD-3117 AC-EZD-3117-2: one marker object per marked visible object, at that object', () => {
  it('a failing receptacle and a failing wall each get a marker at their object; the marked demo wall gets none', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    scene.checkMarkers.set(
      checkMarkerTargets([
        result('NEC-210.8', k.receptacle, 'fail'),
        result('NEC-406.4', k.receptacle, 'fail'),
        result('W-001', k.north, 'fail', { objectType: 'wall' }),
        result('W-002', k.demoWall, 'fail', { objectType: 'wall' }),
      ]),
    );
    // Demo is off in 3D (the proposed condition), so the demo wall is not drawn and has no marker.
    expect(scene.meshOf(k.demoWall)?.visible ?? false).toBe(false);
    const marks = scene.checkMarkers.list();
    expect(marks.map((m) => m.objectId).sort()).toEqual([k.receptacle, k.north].sort());
    const rec = marks.find((m) => m.objectId === k.receptacle)!;
    expect(rec.count).toBe(2);
    expect(rec.position).toEqual(centreOf(scene, k.receptacle));
    // The receptacle is 8.75" along the north wall from its west inside end, 42" to centre.
    expect(rec.position.x).toBeCloseTo(8.75, 6);
    expect(rec.position.z).toBeCloseTo(42, 6);
    expect(marks.find((m) => m.objectId === k.north)!.position).toEqual(centreOf(scene, k.north));
    // One marker object in the scene per marker.
    const named: string[] = [];
    scene.object.traverse((n) => {
      if (n.name.startsWith('check-marker:')) named.push(n.name);
    });
    expect(named.sort()).toEqual([`check-marker:${k.receptacle}`, `check-marker:${k.north}`].sort());
    scene.dispose();
  });

  it('turning Demo on shows the demo wall, which is then a visible object with its marker', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    scene.checkMarkers.set([{ objectId: k.demoWall, count: 1 }]);
    expect(scene.checkMarkers.list()).toEqual([]);
    scene.layers.set('demo', { visible: true });
    expect(scene.checkMarkers.list().map((m) => m.objectId)).toEqual([k.demoWall]);
    scene.dispose();
  });

  it('a marker is hidden with its object (its layer off, hidden for the session) and comes back with it', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    scene.checkMarkers.set([{ objectId: k.receptacle, count: 1 }]);
    scene.layers.set('electrical', { visible: false });
    expect(scene.checkMarkers.list()).toEqual([]);
    scene.layers.set('electrical', { visible: true });
    expect(scene.checkMarkers.list()).toHaveLength(1);
    scene.hidden.hide(k.receptacle);
    expect(scene.checkMarkers.list()).toEqual([]);
    scene.hidden.showAll();
    expect(scene.checkMarkers.list()).toHaveLength(1);
    scene.dispose();
  });

  it('markers are not picked and do not change the scene\'s box or stats', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    const box = scene.bounds().clone();
    const stats = scene.stats();
    scene.checkMarkers.set([{ objectId: k.receptacle, count: 1 }]);
    expect(scene.bounds().equals(box)).toBe(true);
    const counts = (x: typeof stats) => ({ ...x, built: 0, frames: 0, lastRebuilt: [] });
    expect(counts(scene.stats())).toEqual(counts(stats));
    let marker: Mesh | undefined;
    scene.object.traverse((n) => {
      if (n.name === `check-marker:${k.receptacle}`) marker = n as Mesh;
    });
    const hits: unknown[] = [];
    // A ray straight through the marker's centre hits nothing (the Measure tool and picks never take it).
    marker!.raycast({ ray: { origin: marker!.position.clone().setY(-100), direction: new Vector3(0, 1, 0) } } as never, hits as never);
    expect(hits).toEqual([]);
    scene.dispose();
  });

  it('a scene with no markers set has no marker node (a sheet, export or render scene gains nothing)', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    const names: string[] = [];
    scene.object.traverse((n) => names.push(n.name));
    expect(names.some((n) => n.includes('check-marker'))).toBe(false);
    scene.checkMarkers.set([{ objectId: k.receptacle, count: 1 }]);
    scene.checkMarkers.set([]);
    const after: string[] = [];
    scene.object.traverse((n) => after.push(n.name));
    expect(after.some((n) => n.includes('check-marker'))).toBe(false);
    scene.dispose();
  });
});

describe('EZD-3117 a captured frame (saved view thumbnail, option snapshot, render input) has no marker', () => {
  afterEach(() => vi.useRealTimers());

  it('the markers are hidden while a capture waits and shown again when it ends, here by its timeout', async () => {
    vi.useFakeTimers();
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    scene.checkMarkers.set([{ objectId: k.receptacle, count: 1 }]);
    let group: { visible: boolean } | undefined;
    scene.object.traverse((n) => {
      if (n.name === 'scene-3d-check-markers') group = n;
    });
    expect(group?.visible).toBe(true);
    const waiting = scene.afterFrame(() => new ImageData(1, 1)).catch((e: Error) => e.message);
    expect(group!.visible).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await waiting).toBe('plan.capture_timeout');
    expect(group!.visible).toBe(true);
    // The markers themselves were kept through the capture.
    expect(scene.checkMarkers.list()).toHaveLength(1);
    scene.dispose();
  });
});

describe('EZD-3117 the 3D markers\' life: kept after an edit, removed with the object, replaced by the next run', () => {
  const move = (store: ModelStore, id: string, offset: number) => {
    const v = store.getState().objects.get(id)!;
    const g = v.data.geometry as { host: Host };
    store.applyEdit([{ id, value: { ...v, data: { ...v.data, geometry: { ...g, host: { ...g.host, offset } } } } }]);
  };

  it('moving the receptacle moves its marker; deleting it removes the marker', () => {
    const k = kitchen();
    const scene = createScene3d({ store: k.store });
    scene.checkMarkers.set([{ objectId: k.receptacle, count: 1 }]);
    move(k.store, k.receptacle, 30);
    const [m] = scene.checkMarkers.list();
    expect(m!.position.x).toBeCloseTo(30, 6);
    expect(m!.position).toEqual(centreOf(scene, k.receptacle));
    k.store.applyEdit([{ id: k.receptacle, value: null }]);
    expect(scene.checkMarkers.list()).toEqual([]);
    scene.dispose();
  });
});

describe('EZD-3117 AC-EZD-3117-3: the editor scene follows the check run the page holds', () => {
  beforeEach(() => {
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a failing run marks the receptacle; a new run with no failures removes the marker', () => {
    const k = kitchen();
    const plan = { attachCanvas: async () => 'ready' as const, setCanvasRect: () => {} };
    const c = { routed: k.store, phase: null, floors: undefined, plan } as unknown as Parameters<typeof attach>[0];
    const page = createFeaturePage('3d');
    page.checkResults.set([result('NEC-210.8', k.receptacle, 'fail')]);
    const set = vi.fn<(own: Scene3dOwn) => void>();
    const stop = attach(c, null, 'p-1', true, set, page);
    const scene = set.mock.calls.at(-1)![0].scene!;
    expect(scene.checkMarkers.list().map((m) => m.objectId)).toEqual([k.receptacle]);
    page.checkResults.set([
      result('E-009', k.receptacle, 'cannot_check', { need: 'height' }),
    ]);
    expect(scene.checkMarkers.list()).toEqual([]);
    page.checkResults.set([result('NEC-210.8', k.north, 'fail', { objectType: 'wall' })]);
    expect(scene.checkMarkers.list().map((m) => m.objectId)).toEqual([k.north]);
    page.checkResults.set(null);
    expect(scene.checkMarkers.list()).toEqual([]);
    stop();
  });
});

describe('EZD-3117 AC-EZD-3117-2: the marker code is in the lazy 3D chunk, not the editor\'s first download', () => {
  const SRC = path.join(__dirname, '..', '..');
  const STATIC = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm;
  const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

  it('only lazy/scene-3d files import check-markers-3d', () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) {
          const text = fs.readFileSync(p, 'utf8');
          if (/check-markers-3d/.test(text)) found.push(path.relative(SRC, p));
        }
      }
    };
    walk(SRC);
    expect(found).toEqual(['lazy/scene-3d/scene.ts']);
  });

  it('the editor files that hand the run over import no lazy module and no marker code (types only)', () => {
    for (const rel of ['editor/check/use-editor-check.tsx', 'editor/shared/feature-page.ts']) {
      const specs = [...read(rel).matchAll(STATIC)].map((m) => m[1]!);
      expect(
        specs.filter((s) => /\/lazy\/(scene-3d|elevation-view)/.test(s) || /check-markers/i.test(s)),
        rel,
      ).toEqual([]);
    }
    // The feature page takes the run's results as a type only.
    expect(read('editor/shared/feature-page.ts')).toMatch(/^import type \{ CheckResult \} from '@ezdraft\/geometry';$/m);
  });
});
