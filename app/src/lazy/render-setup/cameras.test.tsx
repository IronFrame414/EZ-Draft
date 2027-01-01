// EZD-3147 (2.5D build spec "Flow of one render" step 1: "the user picks a camera (saved views, presets, or the current
// 3D view) and a quality level, then presses Render"; "Screen layout": "cameras in Render"; AC-EZD-3147-1, -2, -3;
// vault/build/assumptions/EZD-3147.md "Presets", "Eye height", "Inset", "Center"). The sample kitchen
// (packages/geometry/src/fixtures/sample-kitchen.ts) is 145 1/2" x 169 1/2" inside, its room outline (0,0), (145.5,0),
// (145.5,169.5), (0,169.5). Expected values worked by hand:
// - Its center is (145.5 / 2, 169.5 / 2) = (72.75, 84.75); eye and target 66" above the floor (5'-6").
// - Corner 1 (0,0) to the center is (72.75, 84.75), length sqrt(5292.5625 + 7182.5625) = sqrt(12475.125) = 111.6921;
//   12" along it is (12 x 72.75 / 111.6921, 12 x 84.75 / 111.6921) = (7.8161, 9.1054). By symmetry corner 2 (145.5,0)
//   is at (145.5 - 7.8161, 9.1054) = (137.6839, 9.1054), corner 3 (137.6839, 169.5 - 9.1054 = 160.3946), corner 4
//   (7.8161, 160.3946).
// - In scene.json (metres, Y up, plan y to -Z; lib/renders/scene.ts): corner 1's camera is (7.8161 x 0.0254,
//   66 x 0.0254, -9.1054 x 0.0254) = (0.19853, 1.6764, -0.23128), its target (1.84785, 1.6764, -2.15265).
import { parseModelDocument, type StoredObject } from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import type { Objects } from '../../editor/model/patches';
import { createValueStore } from '../../editor/shared/value-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DEFAULT_EYE_HEIGHT_IN, FOV_DEG } from '../scene-3d/navigation';
import type { ViewCamera } from '../scene-3d/saved-views';
import { installFileReader } from '../exporters/model-export.fixture';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { buildRenderBundle } from './bundle';
import { cameraOfAngle, isPicked, renderPathOf, savedCameraFrom, tabCameraFor } from './cameras';
import { CamerasPanel } from './CamerasPanel';
import { GenerateButton } from './GenerateButton';
import { createGenerate } from './generate';
import { rerunSetup, type RerunSettings } from './rerun';
import {
  cameraPresets,
  insideOutline,
  outlineCorners,
  outlinePresets,
  PRESET_EYE_HEIGHT_IN,
  PRESET_FOV_DEG,
} from './presets';
import type { SetupData, SetupDataState } from './setup-data';

installFileReader();

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

function kitchen(): Objects {
  const stored: StoredObject[] = sampleKitchenModel();
  const parsed = parseModelDocument({ objects: stored });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return new Map<string, ObjectValue>(
    parsed.document.objects.map((o) => [
      o.id,
      {
        type: o.type,
        schemaVersion: stored.find((s) => s.id === o.id)!.schema_version,
        data: o.data as unknown as Record<string, unknown>,
      },
    ]),
  );
}

const OUTLINE = [
  { x: 0, y: 0 },
  { x: 145.5, y: 0 },
  { x: 145.5, y: 169.5 },
  { x: 0, y: 169.5 },
];

const VIEW = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Kitchen from door',
  mode: 'orbit',
  position: [10, -200, 60],
  target: [72, 84, 40],
  up: [0, 0, 1],
  fov: 55,
  halfHeight: null,
  eyeHeight: null,
  thumbUrl: null,
} as const;

const TAB: ViewCamera = {
  mode: 'orbit',
  position: [-300, -300, 240],
  target: [72.75, 84.75, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};

function data(state: Partial<SetupDataState> = {}): SetupData {
  const s: SetupDataState = {
    views: { status: 'ready', list: [VIEW] },
    photos: { status: 'ready', list: [], canUpload: true },
    upload: { status: 'idle' },
    ...state,
  };
  return {
    get: () => s,
    subscribe: () => () => {},
    loadViews: async () => {},
    loadPhotos: async () => {},
    upload: async () => {},
    refreshPhoto: async () => {},
  };
}

describe('EZD-3147 presets from the model', () => {
  const presets = cameraPresets(kitchen());

  it('AC-EZD-3147-1 the sample kitchen gives one preset per corner of its rectangular room: four', () => {
    expect(presets).toHaveLength(4);
    expect(presets.map((p) => p.corner)).toEqual([1, 2, 3, 4]);
    expect(new Set(presets.map((p) => p.roomName))).toEqual(new Set(['Kitchen']));
  });

  it('AC-EZD-3147-2 each preset stands inside the outline, 66" up, looking level at the center (72.75, 84.75)', () => {
    for (const p of presets) {
      const [x, y, z] = p.camera.position;
      expect(insideOutline(OUTLINE, { x, y })).toBe(true);
      expect(z).toBe(66);
      expect(p.camera.target).toEqual([72.75, 84.75, 66]);
      expect(p.camera.up).toEqual([0, 0, 1]);
      expect(p.camera.mode).toBe('orbit');
    }
    const at = presets.map((p) => p.camera.position);
    const want = [
      [7.8161, 9.1054],
      [137.6839, 9.1054],
      [137.6839, 160.3946],
      [7.8161, 160.3946],
    ];
    at.forEach((pos, i) => {
      expect(pos[0]).toBeCloseTo(want[i]![0]!, 3);
      expect(pos[1]).toBeCloseTo(want[i]![1]!, 3);
    });
  });

  it('the eye height and field of view are the 3D view\'s own (5\'-6" walk eye, 50°)', () => {
    expect(PRESET_EYE_HEIGHT_IN).toBe(DEFAULT_EYE_HEIGHT_IN);
    expect(PRESET_FOV_DEG).toBe(FOV_DEG);
    for (const p of presets) expect(p.camera.fov).toBe(50);
  });

  it('stands on the floor it is on: a floor 120" up puts the eye at 186"', () => {
    const up = cameraPresets(kitchen(), () => 120);
    for (const p of up) {
      expect(p.camera.position[2]).toBe(186);
      expect(p.camera.target[2]).toBe(186);
    }
  });

  it('a closing repeat and a point on a straight run are not corners', () => {
    const outline = [OUTLINE[0]!, { x: 72.75, y: 0 }, ...OUTLINE.slice(1), OUTLINE[0]!];
    expect(outlineCorners(outline)).toEqual(OUTLINE);
    expect(outlinePresets(outline, 0)).toHaveLength(4);
  });

  it('an L-shaped room gives one preset per corner, all six inside it', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 200 },
      { x: 0, y: 200 },
    ];
    const got = outlinePresets(l, 0);
    expect(got).toHaveLength(6);
    // Centroid: (200 x 100 at (100, 50) and 100 x 100 at (50, 150)) = ((2 x 100 + 50) / 3, (2 x 50 + 150) / 3).
    for (const p of got) {
      expect(p.camera.target[0]).toBeCloseTo(250 / 3, 6);
      expect(p.camera.target[1]).toBeCloseTo(250 / 3, 6);
      expect(insideOutline(l, { x: p.camera.position[0], y: p.camera.position[1] })).toBe(true);
    }
  });
});

describe('EZD-3147 AC-EZD-3147-2 the camera each pick gives', () => {
  it('a saved view gives its stored camera', () => {
    const angle: Angle = { kind: 'view', cameraViewId: VIEW.id, name: VIEW.name };
    expect(cameraOfAngle(angle, [VIEW])).toEqual({
      mode: 'orbit',
      position: [10, -200, 60],
      target: [72, 84, 40],
      up: [0, 0, 1],
      fov: 55,
      halfHeight: null,
      eyeHeight: null,
    });
    expect(cameraOfAngle({ ...angle, cameraViewId: 'gone' }, [VIEW])).toBeNull();
  });

  it('a preset gives its own camera; Current 3D view the 3D tab camera kept for the page', () => {
    const [p] = cameraPresets(kitchen());
    const preset: Angle = { kind: 'camera', source: 'preset', camera: p!.camera, presetId: p!.id, name: 'x' };
    expect(cameraOfAngle(preset, [])).toBe(p!.camera);
    const setup = createValueStore<RenderSetupState>(INITIAL_SETUP);
    const tab = tabCameraFor(setup);
    expect(tabCameraFor(setup)).toBe(tab);
    tab.set(TAB);
    const current: Angle = { kind: 'camera', source: 'current3d', camera: tab.get()! };
    expect(cameraOfAngle(current, [])).toEqual(TAB);
    expect(isPicked(current, 'current3d')).toBe(true);
    expect(isPicked(preset, { preset: p!.id })).toBe(true);
    expect(isPicked(preset, 'current3d')).toBe(false);
  });

  it('the camera goes to the 3D navigation as a perspective camera of the same place', () => {
    expect(savedCameraFrom(TAB)).toEqual({
      projection: 'perspective',
      position: TAB.position,
      target: TAB.target,
      up: TAB.up,
      fov: 50,
      halfHeight: null,
      walk: null,
    });
  });

  it('a setup with no path is a bundle render\'s; the AI path only when asked', () => {
    expect(renderPathOf(INITIAL_SETUP)).toBe('bundle');
    expect(renderPathOf({ path: 'ai' })).toBe('ai');
  });
});

describe('EZD-3147 AC-EZD-3147-1 the Cameras panel', () => {
  const presets = cameraPresets(kitchen());

  function panel(angle: Angle | null, tab: ViewCamera | null = TAB) {
    const setup = createValueStore<RenderSetupState>(
      angle === null ? INITIAL_SETUP : chooseAngle(INITIAL_SETUP, angle),
    );
    const tabCamera = createValueStore<ViewCamera | null>(tab);
    return html(
      <CamerasPanel
        setup={setup}
        data={data()}
        presets={presets}
        tabCamera={tabCamera}
        modeLineOf={() => ({ key: 'orbit', angle: 50 })}
      />,
    );
  }

  it('lists the saved views by name, four presets and Current 3D view, each a labeled button', () => {
    const out = panel(null);
    expect(out).toContain('>Cameras<');
    expect(out).toContain('>Saved views<');
    expect(out).toContain('>Presets<');
    const buttons = [...out.matchAll(/<button type="button"[^>]*data-testid="(render-camera-[a-z]+)"[^>]*>(.*?)<\/button>/g)];
    const labels = (id: string) =>
      buttons.filter((b) => b[1] === id).map((b) => b[2]!.replace(/<[^>]+>/g, ''));
    expect(labels('render-camera-view')).toEqual(['Kitchen from door']);
    expect(labels('render-camera-preset')).toEqual([
      'Kitchen · corner 1',
      'Kitchen · corner 2',
      'Kitchen · corner 3',
      'Kitchen · corner 4',
    ]);
    expect(labels('render-camera-current')).toEqual(['Current 3D vieworbit · 50°']);
    // Keyboard path: plain buttons in the tab order (none taken out of it), none disabled while the 3D view is in.
    expect(buttons).toHaveLength(6);
    for (const b of buttons) {
      expect(b[0]).not.toContain('tabindex="-1"');
      expect(b[0]).not.toContain('disabled');
      expect(b[0]).toContain('aria-pressed="false"');
    }
  });

  it('the pick is pressed', () => {
    const [p] = presets;
    const out = panel({ kind: 'camera', source: 'preset', camera: p!.camera, presetId: p!.id, name: 'Kitchen · corner 1' });
    expect(out).toMatch(new RegExp(`aria-pressed="true"[^>]*data-testid="render-camera-preset" data-preset="${p!.id}"`));
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('Current 3D view waits for the 3D view to load', () => {
    const out = panel(null, null);
    expect(out).toMatch(/aria-pressed="false" disabled="" data-testid="render-camera-current"/);
    expect(out).toContain('Loading the 3D view');
  });

  it('AC-EZD-3147-3 shows no site photo choice and no Style step', () => {
    const out = panel(null);
    expect(out).not.toContain('render-photo');
    expect(out).not.toContain('render-step');
    expect(out).not.toContain('render-model-view');
    expect(out).not.toContain('Site photo');
  });
});

describe('EZD-3147 AC-EZD-3147-3 Render', () => {
  const tiers = { tiers: [{ tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 }] };

  it('the Render button is disabled with no camera chosen, enabled once one is', async () => {
    const off = (async () => Response.json(tiers)) as typeof fetch;
    const none = createValueStore<RenderSetupState>(INITIAL_SETUP);
    const g = createGenerate({ projectId: 'p1', setup: none, data: data(), fetchImpl: off });
    await g.loadTiers();
    const button = (s: typeof none) =>
      html(<GenerateButton setup={s} generate={g} word="render" />).match(/<button[^>]*data-testid="render-generate"[^>]*>.*?<\/button>/)![0];
    expect(button(none)).toContain('disabled=""');
    expect(button(none).replace(/<[^>]+>/g, '')).toBe('Render');
    const [p] = cameraPresets(kitchen());
    const picked = createValueStore<RenderSetupState>(
      chooseAngle(INITIAL_SETUP, { kind: 'camera', source: 'preset', camera: p!.camera, presetId: p!.id, name: 'x' }),
    );
    expect(button(picked)).not.toContain('disabled');
  });

  it('pressing Render with a preset and a quality queues one bundle render whose scene.json holds that camera', async () => {
    const objects = kitchen();
    const [p] = cameraPresets(objects);
    const setup = createValueStore<RenderSetupState>(
      chooseAngle(INITIAL_SETUP, {
        kind: 'camera',
        source: 'preset',
        camera: p!.camera,
        presetId: p!.id,
        name: 'Kitchen · corner 1',
      }),
    );
    const scene = createFakeTus();
    const gltf = createFakeTus();
    const materials = createFakeTus();
    const calls: Record<string, unknown>[] = [];
    const upload = (name: string) => ({ bucket: 'renders', path: `t/p/r-1/bundle/${name}`, token: name, url: `https://storage.test/${name}` });
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://storage.test/scene.json')) return scene.fetchImpl(input, init);
      if (url.startsWith('https://storage.test/model.glb')) return gltf.fetchImpl(input, init);
      if (url.startsWith('https://storage.test/materials.json')) return materials.fetchImpl(input, init);
      if (init?.method === undefined || init.method === 'GET') return Response.json(tiers);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push(body);
      if (body.step === 'start')
        return Response.json(
          {
            renders: [
              {
                id: 'r-1',
                renderNo: 1,
                bundleUpload: { gltf: upload('model.glb'), materials: upload('materials.json'), scene: upload('scene.json') },
              },
            ],
          },
          { status: 201 },
        );
      return Response.json({ renders: [{ id: 'r-1', jobId: 'job-1' }] }, { status: 202 });
    }) as typeof fetch;
    const d = data();
    const g = createGenerate({ projectId: 'p1', setup, data: d, fetchImpl, retryDelaysMs: [] });
    // As RenderPart's bundle source: the pick's camera (cameras.ts cameraOfAngle) at the press.
    g.setBundle(async () => {
      const camera = cameraOfAngle(setup.get().angle, d.get().views.list);
      if (camera === null) throw new Error('no camera');
      return buildRenderBundle(objects, [], { camera, output: { width: 1920, height: 1440 } });
    });
    await g.loadTiers();
    await g.run();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [1] });
    expect(calls.map((c) => c.step)).toEqual(['start', 'queue']);
    expect(calls[0]).toMatchObject({ step: 'start', tier: 'standard', bundle: true });
    expect(calls[1]).toMatchObject({ step: 'queue', renderIds: ['r-1'], bundle: true });
    const file = JSON.parse(new TextDecoder().decode(scene.stored())) as {
      camera: { position: number[]; target: number[]; fov: number };
    };
    const want = { position: [0.19853, 1.6764, -0.23128], target: [1.84785, 1.6764, -2.15265] };
    file.camera.position.forEach((v, i) => expect(v).toBeCloseTo(want.position[i]!, 4));
    file.camera.target.forEach((v, i) => expect(v).toBeCloseTo(want.target[i]!, 4));
    expect(file.camera.fov).toBe(50);
  });
});

describe('EZD-3147 Rerun with tweak keeps the render on its own path', () => {
  const settings = (inputs: Record<string, unknown>): RerunSettings => ({
    renderId: 'r-1',
    tier: 'fast',
    cameraViewId: VIEW.id,
    sitePhotoId: null,
    style: null,
    instructions: 'Pendants on',
    inputs,
    guideUrl: null,
  });
  const angle: Angle = { kind: 'view', cameraViewId: VIEW.id, name: VIEW.name };

  it('a render made on the AI path reruns on the AI path (its style and instruction)', () => {
    expect(renderPathOf(rerunSetup(INITIAL_SETUP, settings({}), angle))).toBe('ai');
  });

  it('a bundle render reruns as a bundle render', () => {
    expect(renderPathOf(rerunSetup(INITIAL_SETUP, settings({ renderKind: 'bundle' }), angle))).toBe('bundle');
  });
});
