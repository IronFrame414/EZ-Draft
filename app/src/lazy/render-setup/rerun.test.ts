// EZD-1113 (S08 Controls "Rerun with tweak | Copies settings into a new setup with an edited instruction"; AC-EZD-1113-2
// "Rerun ... create[s] a new render with previous_render_id set"; vault/build/assumptions/EZD-1113.md Settled "Fix,
// Regenerate, Rerun": "Rerun with tweak: opens S08 setup with the settings copied"). The render's settings come into
// the setup (angle, style, instruction, finishes, mask, tier) with the render as previousRenderId, Generate's start
// sends it, and choosing another angle drops it.
import { describe, expect, it, vi } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { directionInputs } from './direct';
import { startBody } from './generate';
import { directFromInputs, rerunOf, rerunSetup, startRerun, type RerunSettings } from './rerun';
import type { SetupData } from './setup-data';

const P = '11111111-1111-4111-8111-111111111111';
const SRC = '77777777-7777-4777-8777-777777777777';
const VIEW_ID = '44444444-4444-4444-8444-444444444444';
const PHOTO_ID = '22222222-2222-4222-8222-222222222222';

// The inputs Generate stored (direct.ts directionInputs): a tapped finish, the typed instruction, a painted mask.
const INPUTS = {
  style: 'Golden',
  instructions: 'warm afternoon light',
  direct: {
    fromModel: true,
    taps: [
      {
        at: [120, 80],
        frame: { width: 400, height: 300 },
        objectId: 'obj-counter',
        surface: 'top',
        point: [10, 20, 36],
        finish: { catalogItemId: 'cat-quartz', name: 'Calacatta quartz' },
      },
    ],
    instruction: 'warm afternoon light',
    mask: {
      frame: { width: 400, height: 300 },
      strokes: [{ mode: 'paint', size: 32, points: [[10, 10], [60, 40]] }],
    },
  },
};

const SETTINGS: RerunSettings = {
  renderId: SRC,
  tier: 'photoreal',
  cameraViewId: VIEW_ID,
  sitePhotoId: null,
  style: 'Golden',
  instructions: 'warm afternoon light',
  inputs: INPUTS,
  guideUrl: null,
};

function stubData(): SetupData {
  return {
    get: () => ({
      views: { status: 'ready', list: [{ id: VIEW_ID, name: 'Kitchen', thumbUrl: null } as never] },
      photos: {
        status: 'ready',
        list: [
          {
            id: PHOTO_ID,
            name: 'IMG_2041.HEIC',
            createdAt: '2026-10-02T15:00:00Z',
            usedAsBefore: true,
            displayUrl: 'https://media.test/p1.jpg',
          },
        ],
        canUpload: true,
      },
      upload: { status: 'idle' },
    }),
    subscribe: () => () => {},
    loadViews: vi.fn(async () => {}),
    loadPhotos: vi.fn(async () => {}),
    upload: async () => {},
    refreshPhoto: async () => {},
  };
}

const VIEW: Angle = { kind: 'view', cameraViewId: VIEW_ID, name: 'Kitchen' };

describe('EZD-1113 Rerun with tweak', () => {
  it('reads the render from the address; anything else is no rerun', () => {
    expect(rerunOf(`?view=render&rerun=${SRC}`)).toBe(SRC);
    expect(rerunOf('?view=render')).toBeNull();
    expect(rerunOf('?rerun=nope')).toBeNull();
  });

  it("copies the render's finishes, instruction and mask into Step 2", () => {
    const d = directFromInputs(INPUTS, 'warm afternoon light');
    expect(d.instruction).toBe('warm afternoon light');
    expect(d.taps).toEqual([
      {
        at: [120, 80],
        frame: { width: 400, height: 300 },
        objectId: 'obj-counter',
        surface: 'top',
        point: [10, 20, 36],
        finish: { catalogItemId: 'cat-quartz', name: 'Calacatta quartz' },
      },
    ]);
    // What Generate stores again is what the render had.
    const again = directionInputs({ style: 'Golden', direct: d });
    expect(again).toEqual(INPUTS);
    expect(directFromInputs({}, null).instruction).toBe('');
  });

  it('AC-EZD-1113-2 the copied setup is on Step 2 and Generate sends the render as previousRenderId', () => {
    const s = rerunSetup(INITIAL_SETUP, SETTINGS, VIEW);
    expect(s.angle).toEqual(VIEW);
    expect(s.step).toBe('style');
    expect(s.style).toBe('Golden');
    expect(s.previousRenderId).toBe(SRC);
    const body = startBody(s, { tier: 'photoreal', count: 1, designOptionId: null, guide: true });
    expect(body).toMatchObject({
      step: 'start',
      tier: 'photoreal',
      cameraViewId: VIEW_ID,
      style: 'Golden',
      instructions: 'warm afternoon light',
      previousRenderId: SRC,
    });
    // A plain setup sends no previousRenderId at all.
    const plain = startBody(chooseAngle(INITIAL_SETUP, VIEW), {
      tier: 'photoreal',
      count: 1,
      designOptionId: null,
      guide: true,
    });
    expect(plain).not.toHaveProperty('previousRenderId');
  });

  it('choosing another angle makes it a new render (no previous render)', () => {
    const s = rerunSetup(INITIAL_SETUP, SETTINGS, VIEW);
    const other = chooseAngle(s, { kind: 'view', cameraViewId: P, name: 'Family room' });
    expect(other.previousRenderId).toBeUndefined();
  });

  it("an unsaved camera's render comes back as that camera, its guide image as the still", () => {
    const camera = {
      mode: 'orbit',
      position: [30, 30, 54],
      target: [0, 0, 40],
      up: [0, 0, 1],
      fov: 60,
      halfHeight: null,
      eyeHeight: null,
    };
    return (async () => {
      const setup = createValueStore<RenderSetupState>(INITIAL_SETUP);
      const pick = vi.fn();
      const fetchImpl = vi.fn(async () =>
        Response.json({
          ...SETTINGS,
          cameraViewId: null,
          inputs: { camera, ...INPUTS },
          guideUrl: 'https://s/guide.png',
        }),
      ) as unknown as typeof fetch;
      await startRerun({
        projectId: P,
        setup,
        data: stubData(),
        generate: { pick },
        fetchImpl,
        location: { search: `?view=render&rerun=${SRC}`, href: `http://x/projects/${P}?view=render&rerun=${SRC}` },
        replaceUrl: vi.fn(),
      });
      expect(setup.get().angle).toEqual({ kind: 'camera', source: 'model', camera, still: 'https://s/guide.png' });
      expect(pick).toHaveBeenCalledWith('photoreal');
    })();
  });

  it('startRerun reads the settings once, picks the tier and takes the mark out of the address', async () => {
    const setup = createValueStore<RenderSetupState>(INITIAL_SETUP);
    const pick = vi.fn();
    const replaceUrl = vi.fn();
    const fetchImpl = vi.fn(async () =>
      Response.json({ ...SETTINGS, cameraViewId: null, sitePhotoId: PHOTO_ID }),
    ) as unknown as typeof fetch;
    const deps = {
      projectId: P,
      setup,
      data: stubData(),
      generate: { pick },
      fetchImpl,
      location: { search: `?view=render&rerun=${SRC}`, href: `http://x/projects/${P}?view=render&rerun=${SRC}` },
      replaceUrl,
    };
    await startRerun(deps);
    await startRerun(deps);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchImpl).mock.calls[0]?.[0]).toBe(`/api/projects/${P}/renders/${SRC}/regenerate`);
    expect(replaceUrl).toHaveBeenCalledWith(`/projects/${P}?view=render`);
    expect(setup.get().angle).toMatchObject({ kind: 'photo', sitePhotoId: PHOTO_ID });
    expect(setup.get().previousRenderId).toBe(SRC);
    expect(pick).toHaveBeenCalledWith('photoreal');
  });

  it('a render whose saved view is gone, or a refused read, leaves the setup as it was', async () => {
    for (const answer of [
      Response.json({ ...SETTINGS, cameraViewId: '55555555-5555-4555-8555-555555555555' }),
      Response.json({}, { status: 404 }),
    ]) {
      const setup = createValueStore<RenderSetupState>(INITIAL_SETUP);
      const pick = vi.fn();
      await startRerun({
        projectId: P,
        setup,
        data: stubData(),
        generate: { pick },
        fetchImpl: vi.fn(async () => answer) as unknown as typeof fetch,
        location: { search: `?rerun=${SRC}`, href: `http://x/projects/${P}?rerun=${SRC}` },
        replaceUrl: vi.fn(),
      });
      expect(setup.get()).toBe(INITIAL_SETUP);
      expect(pick).not.toHaveBeenCalled();
    }
  });
});
