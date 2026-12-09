// EZD-1118 (S07 Controls "Render A/B/C | Inspector | Opens Render setup (08) with all options queued from the current
// angle. | Render permission for chosen tier. Angle required. No edit lock needed."; S07 Permissions "Render A/B/C: Run
// fast renders, Run standard renders or Run photoreal renders, by tier chosen. Controls a user lacks permission for are
// hidden."; S08 Entry points "iPad Fast render button"; vault/build/assumptions/EZD-1118.md Settled "Render A/B/C",
// "What Generate queues", "iPad Fast render button"; 05-screens.md#Q-0630 "every action on a tablet must work without a
// keyboard"): what the 3D screen asks of the Render setup, and the two buttons. The scene is a stand-in that records
// which option was shown at each frame (CLAUDE.md rule 5: no route is called; the tiers come from a stub).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import type { OptionCosts } from './option-costs';
import { createOptionView } from './option-view';
import { Options3d } from './Options3d';
import {
  askFastRender,
  askRenderOptions,
  captureOptions,
  createRenderTiers,
  isIpad,
  OPTION_PASS_GRID,
  renderRequest,
  visibleIdsNow,
  type AskDeps,
  type RenderTierId,
  type RenderTiers,
} from './render-request';
import type { Scene3d } from './scene';
import { FastRenderButton } from './Toolbar3d';

const GROUP = '70000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';
const P = '11111111-1111-4111-8111-111111111111';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const opt = (label: 'A' | 'B' | 'C'): ObjectValue => ({
  type: 'design_option',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    groupId: GROUP,
    groupName: 'Family room · faux beams',
    label,
    name: `Option ${label}`,
    status: 'draft',
    modelDelta: [],
  },
});

const costs: OptionCosts = {
  get: () => ({ kind: 'hidden' }),
  subscribe: () => () => {},
  load: async () => {},
  save: async () => true,
  copy: async () => true,
};

function model(labels: ('A' | 'B' | 'C')[] = ['A', 'B', 'C']) {
  const ids = { A, B, C };
  const store = createModelStore({ objects: new Map(labels.map((l) => [ids[l], opt(l)])) });
  return { store, view: createOptionView(store) };
}

const STATE = {
  projection: 'perspective',
  mode: 'orbit',
  position: [-120, -200, 160],
  target: [60, 48, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: 0,
  eyeHeight: 66,
};

// A scene whose frame and picks tell which option the view showed when they were read.
function fakeScene(view: ReturnType<typeof createOptionView>) {
  const shown = () => view.getChoice().option?.data.label ?? '-';
  const scene = {
    navigation: { state: () => STATE },
    pickObjects: () => [{ id: `beam-${shown()}` }, { id: 'wall-1' }],
    afterFrame: async () => {
      throw new Error('not read in these tests');
    },
  } as unknown as AskDeps['scene'];
  return { scene, still: async () => `blob:still-${shown()}` };
}

const tiersOf = (list: RenderTierId[] | null): RenderTiers => ({
  get: () => list,
  subscribe: () => () => {},
  load: async () => {},
});

afterEach(() => renderRequest.set(null));

describe('EZD-1118 Render A/B/C: each option drawn from the 3D camera', () => {
  it('shows each option of the group in turn and keeps its drawing and the objects it shows', async () => {
    const { view } = model();
    const { scene, still } = fakeScene(view);
    const shots = await captureOptions({ scene, view, still });
    expect(shots).toEqual([
      { id: A, label: 'A', still: 'blob:still-A', visibleObjectIds: ['beam-A', 'wall-1'] },
      { id: B, label: 'B', still: 'blob:still-B', visibleObjectIds: ['beam-B', 'wall-1'] },
      { id: C, label: 'C', still: 'blob:still-C', visibleObjectIds: ['wall-1', 'beam-C'].sort() },
    ]);
  });

  it('puts back the option that was shown, also when a drawing fails', async () => {
    const { view } = model();
    view.select(B);
    const { scene, still } = fakeScene(view);
    await captureOptions({ scene, view, still });
    expect(view.getChoice().option?.id).toBe(B);
    await expect(
      captureOptions({
        scene,
        view,
        still: async () => {
          throw new Error('lost');
        },
      }),
    ).rejects.toThrow('lost');
    expect(view.getChoice().option?.id).toBe(B);
  });

  it('the id pass picks at every point of the 40 by 24 grid', () => {
    let picks = 0;
    const ids = visibleIdsNow({
      pickObjects: (ndc) => {
        picks += 1;
        expect(Math.abs(ndc.x)).toBeLessThan(1);
        expect(Math.abs(ndc.y)).toBeLessThan(1);
        return [{ id: ndc.x < 0 ? 'left' : 'right' }] as never;
      },
    });
    expect(OPTION_PASS_GRID).toEqual({ cols: 40, rows: 24 });
    expect(picks).toBe(960);
    expect(ids).toEqual(['left', 'right']);
  });

  it('AC-EZD-1118-1 the ask holds the 3D camera and one entry per option: three for A, B and C', async () => {
    const { view } = model();
    view.select(B);
    const { scene, still } = fakeScene(view);
    const asked = await askRenderOptions({ projectId: P, scene, view, still });
    expect(renderRequest.get()).toBe(asked);
    expect(asked?.projectId).toBe(P);
    expect(asked?.options?.map((o) => o.id)).toEqual([A, B, C]);
    expect(asked?.tier).toBeNull();
    expect(asked?.camera).toEqual({
      mode: 'orbit',
      position: [-120, -200, 160],
      target: [60, 48, 48],
      up: [0, 0, 1],
      fov: 50,
      halfHeight: null,
      eyeHeight: null,
    });
    // The setup's preview is the option that was shown.
    expect(asked?.still).toBe('blob:still-B');
  });

  it('a group of two options asks for two; a model with no options asks for nothing', async () => {
    const two = model(['A', 'B']);
    const s2 = fakeScene(two.view);
    const asked = await askRenderOptions({ projectId: P, view: two.view, ...s2 });
    expect(asked?.options?.map((o) => o.label)).toEqual(['A', 'B']);
    renderRequest.set(null);
    const none = model([]);
    const s0 = fakeScene(none.view);
    expect(await askRenderOptions({ projectId: P, view: none.view, ...s0 })).toBeNull();
    expect(renderRequest.get()).toBeNull();
  });
});

describe('EZD-1118 Render A/B/C: the inspector button', () => {
  const panel = (tiers: RenderTiers | null, o: { canEditModel?: boolean; mayEdit?: boolean } = {}) => {
    const { store, view } = model();
    const { scene } = fakeScene(view);
    return render(
      <Options3d
        view={view}
        routed={store}
        costs={costs}
        canEditModel={o.canEditModel ?? true}
        mayEdit={o.mayEdit ?? true}
        render={tiers === null ? null : { projectId: P, scene, tiers }}
      />,
    );
  };
  const button = (out: string) =>
    /<button[^>]*data-testid="scene-3d-option-render"[^>]*>([^<]*)</.exec(out);

  it('shows "Render A/B/C" to a member who may run any one render tier', () => {
    for (const tier of ['fast', 'standard', 'photoreal'] as const) {
      expect(button(panel(tiersOf([tier])))?.[1]).toBe('Render A/B/C');
    }
  });

  it('hidden without a render permission, and until the tiers are known', () => {
    expect(button(panel(tiersOf([])))).toBeNull();
    expect(button(panel(tiersOf(null)))).toBeNull();
    expect(button(panel(null))).toBeNull();
  });

  it('needs neither Edit model nor the edit lock', () => {
    const out = panel(tiersOf(['standard']), { canEditModel: false, mayEdit: false });
    expect(button(out)?.[0]).not.toContain('disabled');
    expect(out).not.toContain('scene-3d-option-duplicate');
  });
});

describe('EZD-1118 iPad Fast render button', () => {
  const scene = {} as Scene3d;
  const bar = (ipad: boolean, tiers: RenderTierId[] | null) =>
    render(
      <FastRenderButton scene={scene} projectId={P} ipad={() => ipad} tiers={tiersOf(tiers)} />,
    );

  it('on an iPad with Run fast renders: a button reading "Fast render"', () => {
    const out = bar(true, ['fast', 'standard']);
    expect(out).toContain('data-testid="scene-3d-fast-render"');
    expect(out).toContain('Fast render');
    // A real button: it is pressed by touch, with no keyboard (Q-0630).
    expect(out).toMatch(/<button type="button"[^>]*data-testid="scene-3d-fast-render"/);
  });

  it('hidden off the iPad, and without Run fast renders', () => {
    expect(bar(false, ['fast'])).not.toContain('<button');
    expect(bar(true, ['standard', 'photoreal'])).not.toContain('<button');
    expect(bar(true, null)).not.toContain('<button');
  });

  it('iPad is any iPad user agent, or a Mac with more than one touch point', () => {
    expect(isIpad({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' })).toBe(true);
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    expect(isIpad({ userAgent: mac, maxTouchPoints: 5 })).toBe(true);
    expect(isIpad({ userAgent: mac, maxTouchPoints: 0 })).toBe(false);
    expect(isIpad({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 10 })).toBe(
      false,
    );
  });

  it('the press asks for the setup with the 3D camera and Fast selected, and no options', async () => {
    const { view } = model();
    const { scene: s, still } = fakeScene(view);
    const asked = await askFastRender({ projectId: P, scene: s, still });
    expect(renderRequest.get()).toBe(asked);
    expect(asked.tier).toBe('fast');
    expect(asked.options).toBeNull();
    expect(asked.camera.position).toEqual([-120, -200, 160]);
    expect(asked.still).toBe('blob:still-A');
  });
});

describe('EZD-1118 the tiers the viewer may run', () => {
  it('reads the renders route once and keeps the tier names', async () => {
    let reads = 0;
    const tiers = createRenderTiers(P, (async (url: RequestInfo | URL) => {
      reads += 1;
      expect(String(url)).toBe(`/api/projects/${P}/renders`);
      return Response.json({ tiers: [{ tier: 'fast', hasModel: true, outputSize: '1k' }] });
    }) as typeof fetch);
    expect(tiers.get()).toBeNull();
    await tiers.load();
    await tiers.load();
    expect(tiers.get()).toEqual(['fast']);
    expect(reads).toBe(1);
  });

  it('a failed read leaves them unknown (the buttons stay hidden) and the next ask reads again', async () => {
    let reads = 0;
    const tiers = createRenderTiers(P, (async () => {
      reads += 1;
      return reads === 1 ? new Response(null, { status: 500 }) : Response.json({ tiers: [] });
    }) as typeof fetch);
    await tiers.load();
    expect(tiers.get()).toBeNull();
    await tiers.load();
    expect(tiers.get()).toEqual([]);
  });
});
