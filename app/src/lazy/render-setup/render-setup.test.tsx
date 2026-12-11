// EZD-1106 (AC-EZD-1106-1 "Steps 2 and 3 stay locked until an angle is chosen"; S08 Controls "Step bar", "Saved view
// tile", "Model view (orbit)", "Current 3D camera · Use", "Site photo drop zone / browse" "Upload JPG or HEIC ... Any
// render permission", "Uploaded photo row" "Shows date and use ('used as Before')"; S08 States "No saved views and no
// photos"; board S08Render; vault/build/assumptions/EZD-1106.md Settled rows): the setup's steps, the panel and step bar
// as drawn (static markup: the unit project has no DOM; the clicks are in e2e/render-angle.spec.ts), the photo's JPEG
// size and kind, the upload's calls (app routes stubbed, the signed uploads to the in-memory TUS server, rule 5) and
// the Render rail.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SitePhotoUploadError, uploadSitePhoto } from './api';
import {
  chooseAngle,
  goToStep,
  INITIAL_SETUP,
  stepStates,
  type Angle,
  type RenderSetupState,
} from './angle';
import { AnglePanel } from './AnglePanel';
import { AllowanceStatus } from './RenderSetup';
import { RAIL_3D_TOOLS } from '../scene-3d/rail-3d';
import { RAIL_RENDER_TOOLS, railRender } from './rail-render';
import { StepBar } from './StepBar';
import { createSetupData, type SetupData, type SetupDataState } from './setup-data';
import { sitePhotoKind, sitePhotoSize } from '../../workers/site-photo-rules';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const CAMERA = {
  mode: 'orbit',
  position: [0, -240, 96],
  target: [0, 0, 48],
  up: [0, 0, 1],
  fov: 60,
  halfHeight: null,
  eyeHeight: null,
} as const;

const ANGLES: readonly Angle[] = [
  { kind: 'view', cameraViewId: 'v1', name: 'Kitchen, fam rm' },
  { kind: 'camera', source: 'model', camera: CAMERA },
  { kind: 'camera', source: 'current3d', camera: CAMERA },
  {
    kind: 'photo',
    sitePhotoId: 'p1',
    name: 'IMG_2041.HEIC',
    displayUrl: 'https://media/p1.jpg',
    createdAt: '2026-10-02T15:00:00Z',
  },
];

function data(state: Partial<SetupDataState>): SetupData {
  const s: SetupDataState = {
    views: { status: 'ready', list: [] },
    photos: { status: 'ready', list: [], canUpload: false },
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

describe('EZD-1106 render setup steps', () => {
  it('AC-EZD-1106-1 with no angle, Steps 2 and 3 are locked and a press on them does nothing', () => {
    expect(stepStates(INITIAL_SETUP)).toEqual({
      angle: 'current',
      style: 'locked',
      generate: 'locked',
    });
    expect(goToStep(INITIAL_SETUP, 'style')).toBe(INITIAL_SETUP);
    expect(goToStep(INITIAL_SETUP, 'generate')).toBe(INITIAL_SETUP);
  });

  it('AC-EZD-1106-1 each of the four sources unlocks Steps 2 and 3 and moves on to Style', () => {
    for (const angle of ANGLES) {
      const s = chooseAngle({ ...INITIAL_SETUP, orbit: true }, angle);
      expect(s.angle).toBe(angle);
      expect(s.orbit).toBe(false);
      expect(stepStates(s)).toEqual({ angle: 'done', style: 'current', generate: 'open' });
      // A done step is clicked to go back to it.
      const back = goToStep(s, 'angle');
      expect(stepStates(back)).toEqual({ angle: 'current', style: 'open', generate: 'open' });
      expect(goToStep(back, 'generate').step).toBe('generate');
    }
  });

  it('AC-EZD-1106-1 the step bar draws Steps 2 and 3 disabled until an angle, then the check and the angle name', () => {
    const none = html(
      <StepBar setup={createValueStore<RenderSetupState>(INITIAL_SETUP)} angleName={null} />,
    );
    expect(none).toMatch(
      /data-testid="render-step-style" data-state="locked" aria-disabled="true"/,
    );
    expect(none).toMatch(
      /data-testid="render-step-generate" data-state="locked" aria-disabled="true"/,
    );
    expect(none).toMatch(
      /data-testid="render-step-angle" data-state="current" aria-current="step"/,
    );
    const chosen = chooseAngle(INITIAL_SETUP, ANGLES[0]!);
    const done = html(
      <StepBar setup={createValueStore<RenderSetupState>(chosen)} angleName="Kitchen, fam rm" />,
    );
    expect(done).not.toContain('aria-disabled');
    expect(done).toContain('· Kitchen, fam rm');
    expect(done).toMatch(
      /data-testid="render-step-style" data-state="current" aria-current="step"/,
    );
  });
});

describe('EZD-1106 angle panel', () => {
  const setup = () => createValueStore<RenderSetupState>(INITIAL_SETUP);

  it('with no saved views and no photos: "Pick the camera first" and "Save a view in 3D or add a site photo"', () => {
    const out = html(<AnglePanel setup={setup()} data={data({})} scene={null} parts={undefined} />);
    expect(out).toContain('Pick the camera first');
    expect(out).toContain('Save a view in 3D or add a site photo');
    // The 3D tab has no camera yet: Use is off.
    expect(out).toMatch(/disabled="" data-testid="render-current-camera-use"/);
  });

  it('lists the saved view tiles with the chosen one checked, and the photos with date and "used as Before"', () => {
    const s = setup();
    s.set(chooseAngle(INITIAL_SETUP, ANGLES[0]!));
    const out = html(
      <AnglePanel
        setup={s}
        scene={null}
        parts={undefined}
        data={data({
          views: {
            status: 'ready',
            list: [
              {
                id: 'v1',
                name: 'Kitchen, fam rm',
                thumbUrl: 'https://thumb/v1.webp',
                ...CAMERA,
                position: [...CAMERA.position],
                target: [...CAMERA.target],
                up: [...CAMERA.up],
              },
              {
                id: 'v2',
                name: 'Vault, look up',
                thumbUrl: null,
                ...CAMERA,
                position: [...CAMERA.position],
                target: [...CAMERA.target],
                up: [...CAMERA.up],
              },
            ],
          },
          photos: {
            status: 'ready',
            canUpload: false,
            list: [
              {
                id: 'p2',
                name: 'IMG_2050.JPG',
                createdAt: '2026-10-09T15:00:00Z',
                usedAsBefore: false,
                displayUrl: null,
              },
              {
                id: 'p1',
                name: 'IMG_2041.HEIC',
                createdAt: '2026-10-02T15:00:00Z',
                usedAsBefore: true,
                displayUrl: 'https://media/p1.jpg',
              },
            ],
          },
        })}
      />,
    );
    expect(out).not.toContain('Save a view in 3D or add a site photo');
    expect(out.match(/data-testid="render-view-tile"/g)).toHaveLength(2);
    expect(out).toMatch(
      /aria-pressed="true" data-testid="render-view-tile"><img src="https:\/\/thumb\/v1.webp"/,
    );
    expect(out).toContain('Oct 2 · used as Before');
    expect(out).toContain('Oct 9<');
    expect(out.indexOf('IMG_2050.JPG')).toBeLessThan(out.indexOf('IMG_2041.HEIC'));
  });

  it('shows the site photo drop zone only to a viewer who may upload (any render permission)', () => {
    expect(
      html(<AnglePanel setup={setup()} data={data({})} scene={null} parts={undefined} />),
    ).not.toContain('render-photo-drop');
    const out = html(
      <AnglePanel
        setup={setup()}
        scene={null}
        parts={undefined}
        data={data({ photos: { status: 'ready', list: [], canUpload: true } })}
      />,
    );
    expect(out).toContain('data-testid="render-photo-drop"');
    expect(out).toContain('Drop a photo or');
    expect(out).toContain('JPG, HEIC');
  });
});

describe('EZD-1106 site photo', () => {
  it('the JPEG is at most 2048 px on its long side and never enlarged', () => {
    expect(sitePhotoSize(4032, 3024)).toEqual({ width: 2048, height: 1536 });
    expect(sitePhotoSize(3024, 4032)).toEqual({ width: 1536, height: 2048 });
    expect(sitePhotoSize(1600, 1200)).toEqual({ width: 1600, height: 1200 });
  });

  it('reads JPG and HEIC from the first bytes; anything else is not a site photo', () => {
    const heic = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
    expect(sitePhotoKind(heic)).toBe('heic');
    expect(sitePhotoKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(
      sitePhotoKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBeNull();
  });

  function stub() {
    const calls: Array<{ url: string; body: unknown }> = [];
    const original = createFakeTus();
    const display = createFakeTus();
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://storage.test/a')) return original.fetchImpl(input, init);
      if (url.startsWith('https://storage.test/b')) return display.fetchImpl(input, init);
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { step: string }) : null;
      calls.push({ url, body });
      if (body?.step === 'start')
        return Response.json(
          {
            sourceFile: { id: 'sf-1' },
            upload: {
              bucket: 'sources',
              path: 't/p/sf-1',
              token: 'a',
              url: 'https://storage.test/a',
            },
            displayUpload: {
              bucket: 'media',
              path: 't/p/photo/sf-1.upload.jpg',
              token: 'b',
              url: 'https://storage.test/b',
            },
          },
          { status: 201 },
        );
      if (body?.step === 'complete') return Response.json({ jobId: 'job-1' }, { status: 202 });
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    return { calls, fetchImpl, original, display };
  }

  const HEIC = Object.assign(
    new Blob([
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 1, 2, 3, 4]),
    ]),
    { name: 'IMG_2041.HEIC' },
  );

  it('a HEIC photo: the original goes up unchanged as image/heic, the worker JPEG beside it, then complete', async () => {
    const { calls, fetchImpl, original, display } = stub();
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 9, 9])], { type: 'image/jpeg' });
    const kinds: string[] = [];
    const done = await uploadSitePhoto({
      projectId: 'p',
      file: HEIC,
      fetchImpl,
      retryDelaysMs: [0],
      prepare: async (job) => {
        kinds.push(job.kind);
        return { ok: true, jpeg };
      },
    });
    expect(done.id).toBe('sf-1');
    expect(kinds).toEqual(['heic']);
    expect(calls).toEqual([
      {
        url: '/api/projects/p/site-photos',
        body: {
          step: 'start',
          originalName: 'IMG_2041.HEIC',
          contentType: 'image/heic',
          size: HEIC.size,
        },
      },
      { url: '/api/projects/p/site-photos', body: { step: 'complete', sourceFileId: 'sf-1' } },
    ]);
    expect(original.stored()).toEqual(new Uint8Array(await HEIC.arrayBuffer()));
    expect(display.stored()).toEqual(new Uint8Array(await jpeg.arrayBuffer()));
  });

  it('a file that is not a JPG or HEIC, or that the browser cannot read, is refused before any request', async () => {
    const { calls, fetchImpl } = stub();
    const png = Object.assign(
      new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]),
      {
        name: 'x.png',
      },
    );
    for (const [file, ok] of [
      [png, true],
      [HEIC, false],
    ] as const) {
      const e = await uploadSitePhoto({
        projectId: 'p',
        file,
        fetchImpl,
        prepare: async () => (ok ? { ok: true, jpeg: new Blob([]) } : { ok: false }),
      }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(SitePhotoUploadError);
      expect((e as SitePhotoUploadError).code).toBe('type');
    }
    expect(calls).toEqual([]);
  });

  // EZD-2087 (AC-EZD-2087-1 "the app swaps the blob for the /media display copy once the upload is stored"): the
  // list read right after the upload can lack the photo's link; the Before image then shows the browser's own JPEG
  // and the list is read again until it has the link.
  function uploaded(links: ReadonlyArray<string | null>) {
    const { fetchImpl: upload } = stub();
    let reads = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/projects/p/site-photos' || typeof init?.body === 'string')
        return upload(input, init);
      const displayUrl = links[Math.min(reads, links.length - 1)] ?? null;
      reads += 1;
      return Response.json({
        photos: [
          {
            id: 'sf-1',
            name: 'IMG_2041.HEIC',
            createdAt: '2026-10-02T15:00:00Z',
            usedAsBefore: false,
            displayUrl,
          },
        ],
        canUpload: true,
      });
    }) as typeof fetch;
    const setup = createValueStore<RenderSetupState>(INITIAL_SETUP);
    const data = createSetupData({
      projectId: 'p',
      setup,
      fetchImpl,
      retryDelaysMs: [0],
      linkDelaysMs: [0, 0, 0],
      prepare: async () => ({
        ok: true,
        jpeg: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 9, 9])], { type: 'image/jpeg' }),
      }),
    });
    const angle = () => setup.get().angle as Extract<Angle, { kind: 'photo' }>;
    return { setup, data, angle, reads: () => reads };
  }
  const LINK = 'https://storage.test/media/t/p/photo/sf-1.jpg?token=1';

  it('EZD-2087 a list read without the link shows the local JPEG, then the link once a later read has it', async () => {
    const u = uploaded([null, null, LINK]);
    await u.data.upload(HEIC);
    expect(u.angle().sitePhotoId).toBe('sf-1');
    expect(u.angle().displayUrl).toMatch(/^blob:/);
    expect(u.setup.get().step).toBe('style');
    await expect.poll(() => u.angle().displayUrl).toBe(LINK);
    // The step and the chosen photo stay; the list is not read again once the link is in.
    expect(u.setup.get().step).toBe('style');
    expect(u.angle().sitePhotoId).toBe('sf-1');
    expect(u.reads()).toBe(3);
    await new Promise((r) => setTimeout(r, 20));
    expect(u.reads()).toBe(3);
  });

  it('EZD-2087 a list read with the link uses it at once and reads the list no more', async () => {
    const u = uploaded([LINK]);
    await u.data.upload(HEIC);
    expect(u.angle().displayUrl).toBe(LINK);
    await new Promise((r) => setTimeout(r, 20));
    expect(u.reads()).toBe(1);
  });

  it('EZD-2087 another angle chosen meanwhile is left alone, and the reads stop when the waits run out', async () => {
    const other = uploaded([null, LINK]);
    await other.data.upload(HEIC);
    other.setup.set(
      chooseAngle(other.setup.get(), { ...other.angle(), sitePhotoId: 'sf-2', displayUrl: 'x' }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(other.angle().displayUrl).toBe('x');
    expect(other.reads()).toBe(1);

    const never = uploaded([null]);
    await never.data.upload(HEIC);
    await new Promise((r) => setTimeout(r, 30));
    // The read of the upload and one per wait (three here).
    expect(never.reads()).toBe(4);
    expect(never.angle().displayUrl).toMatch(/^blob:/);
  });
});

describe('EZD-1106 Render rail', () => {
  function page() {
    const views: string[] = [];
    const pressed: string[] = [];
    return {
      views,
      pressed,
      page: {
        view: { get: () => 'render', set: (v: string) => views.push(v), subscribe: () => () => {} },
        viewPressed: {
          add: () => () => {},
          notify: (v: string) => pressed.push(v),
          clear: () => {},
        },
      } as never,
    };
  }

  it('Catalog (P), Check, Help and the Assistant stay on Render; a drawing tool opens Plan', () => {
    const p = page();
    const rail = railRender(p.page);
    // The standard rail as on 3D (Settled "Render tab rail").
    expect(RAIL_RENDER_TOOLS).toEqual(RAIL_3D_TOOLS);
    expect(rail.tools).toEqual(expect.arrayContaining(['catalog', 'check', 'help', 'wall']));
    for (const id of ['catalog', 'check', 'help', 'assistant'])
      expect(rail.onSelect(id)).toBe(false);
    expect(p.views).toEqual([]);
    expect(rail.onSelect('select')).toBe(true);
    expect(rail.onSelect('wall')).toBe(false);
    expect(p.pressed).toEqual(['plan']);
    expect(p.views).toEqual(['plan']);
  });
});

describe('EZD-1106 Before photo link', () => {
  // The job replaces the browser's JPEG with the display copy (Settled "HEIC display copy"), so a link read just before
  // can point at a file that is gone: the image's error reads the list again and takes the photo's new link.
  it('an image that does not load takes the new link from the list, at most twice per photo', async () => {
    let reads = 0;
    const fetchImpl = (async () => {
      reads += 1;
      return Response.json({
        photos: [
          {
            id: 'sf-1',
            name: 'photo.heic',
            createdAt: '2026-10-02T15:00:00Z',
            usedAsBefore: false,
            displayUrl: `https://storage.test/sf-1.jpg?token=${reads}`,
          },
        ],
        canUpload: true,
      });
    }) as typeof fetch;
    const setup = createValueStore<RenderSetupState>(
      chooseAngle(INITIAL_SETUP, {
        kind: 'photo',
        sitePhotoId: 'sf-1',
        name: 'photo.heic',
        displayUrl: 'https://storage.test/sf-1.upload.jpg?token=0',
        createdAt: '2026-10-02T15:00:00Z',
      }),
    );
    const data = createSetupData({ projectId: 'p', setup, fetchImpl });
    await data.refreshPhoto('sf-1');
    const angle = () => setup.get().angle as Extract<Angle, { kind: 'photo' }>;
    expect(angle().displayUrl).toBe('https://storage.test/sf-1.jpg?token=1');
    expect(setup.get().step).toBe('style');
    await data.refreshPhoto('sf-1');
    await data.refreshPhoto('sf-1');
    expect(reads).toBe(2);
    expect(angle().displayUrl).toBe('https://storage.test/sf-1.jpg?token=2');
    // Another photo chosen meanwhile is left alone.
    setup.set(chooseAngle(setup.get(), { ...angle(), sitePhotoId: 'sf-2', displayUrl: 'x' }));
    await data.refreshPhoto('sf-2');
    expect(angle().displayUrl).toBe('x');
  });
});

// EZD-1117 (S08 Render spend "Left panel footer, status bar | Dollars spent against the company allowance. | Read
// only."; board S08Render left panel "Allowance left $42.50 · auto-refills", status bar "$42.50 allowance";
// vault/build/assumptions/EZD-1117.md Settled "Where Allowance left shows": hidden without See company costs).
describe('EZD-1117 allowance left', () => {
  const setup = () => createValueStore<RenderSetupState>(INITIAL_SETUP);
  const ready = (leftUsd: number | null) => data({ allowance: { status: 'ready', leftUsd } });

  it('the left panel footer reads "Allowance left" and "$42.50 · auto-refills"', () => {
    const out = html(<AnglePanel setup={setup()} data={ready(42.5)} scene={null} parts={undefined} />);
    expect(out).toContain('data-testid="render-allowance-left"');
    expect(out).toContain('Allowance left');
    expect(out).toContain('$42.50 · auto-refills');
  });

  it('the status bar reads "$42.50 allowance"', () => {
    expect(html(<AllowanceStatus data={ready(42.5)} />)).toContain('$42.50 allowance');
  });

  it('a used-up allowance after its refill reads the new balance ($49.98)', () => {
    expect(html(<AllowanceStatus data={ready(49.98)} />)).toContain('$49.98 allowance');
  });

  it('hidden when the route sends no figure (no See company costs, or no allowance set)', () => {
    const out = html(<AnglePanel setup={setup()} data={ready(null)} scene={null} parts={undefined} />);
    expect(out).not.toContain('render-allowance-left');
    expect(out).not.toContain('Allowance left');
    expect(html(<AllowanceStatus data={ready(null)} />)).not.toContain('render-status-allowance');
    expect(html(<AllowanceStatus data={data({})} />)).not.toContain('render-status-allowance');
  });

  it('the setup data reads allowanceLeftUsd from the tiers route, and nothing when the key is absent', async () => {
    const bodies: unknown[] = [{ tiers: [], allowanceLeftUsd: 42.5 }, { tiers: [] }];
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return Response.json(bodies.shift());
    }) as typeof fetch;
    const d = createSetupData({ projectId: 'p 1', setup: setup(), fetchImpl });
    expect(d.get().allowance).toEqual({ status: 'loading', leftUsd: null });
    await d.loadAllowance?.();
    expect(d.get().allowance).toEqual({ status: 'ready', leftUsd: 42.5 });
    await d.loadAllowance?.();
    expect(d.get().allowance).toEqual({ status: 'ready', leftUsd: null });
    expect(urls).toEqual(['/api/projects/p%201/renders', '/api/projects/p%201/renders']);
  });
});
