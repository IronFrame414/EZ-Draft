// EZD-1113 (AC-EZD-1113-1 "Fix marked area is disabled until a mask exists"; AC-EZD-1113-2 "Fix, Regenerate and Rerun
// each create a new render with previous_render_id set"; S08b Controls "Mark area to fix | Render permission", "Fix
// marked area | ... Shows estimated $ cost. | Enabled only when a mask exists.", "Regenerate | Reruns with the same
// settings, or opens settings to tweak.", "Compare to previous | Render card segment"; S08b Permissions "Controls a user
// lacks permission for are hidden", "Cost value: See company costs"; board S08bRenderView "Fix marked area",
// "Regenerate"; vault/build/assumptions/EZD-1113.md Settled "Compare to previous": "hidden when none"). The rules, the
// presses' requests (fix.ts) and the screen's first draw. Painting a mask in the browser is driven in
// app/e2e/render-fix-regenerate.spec.ts (no DOM test environment here).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createFakeTus } from '../../../../../../../test-utils/storage/fake-tus';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderView } from '../../../../../../server/renders/view';
import { runFix, runRegenerate } from './fix';
import {
  brushFraction,
  canFix,
  MASK_BRUSH_PX,
  maskExists,
  renderHref,
  rerunHref,
  type MaskStroke,
} from './render-view';
import { RenderViewScreen } from './RenderViewScreen';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const NEW = '99999999-9999-4999-8999-999999999999';
const PREV = '22222222-2222-4222-8222-222222222222';

const html = (node: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const view = (over: Partial<RenderView> = {}): RenderView => ({
  id: R,
  projectId: P,
  code: 'K01',
  name: 'Kitchen from family room',
  renderNo: 3,
  version: 3,
  versionCount: 3,
  tier: 'photoreal',
  status: 'needs_review',
  modelChanged: false,
  errorText: null,
  style: 'Bright transitional',
  instructions: null,
  modelLabel: null,
  option: null,
  createdAt: '2026-10-08T15:58:00Z',
  createdBy: 'Josh Bishop',
  previewUrl: 'https://s/1600.jpg',
  hasFull: true,
  hasSitePhoto: false,
  beforeUrl: null,
  modelUrl: null,
  filmstrip: [],
  selections: [],
  comments: [],
  previous: null,
  ...over,
});

const screen = (v: RenderView, o: { canEdit?: boolean; fixCostUsd?: number } = {}) =>
  html(
    <RenderViewScreen
      view={v}
      project={null}
      canEdit={o.canEdit ?? true}
      canRender
      {...(o.fixCostUsd === undefined ? {} : { fixCostUsd: o.fixCostUsd })}
      fetchImpl={vi.fn() as never}
    />,
  );

const tag = (markup: string, testId: string): string => {
  const m = markup.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  if (m === null) throw new Error(`no ${testId}`);
  return m[0];
};

const STROKE: MaskStroke = { size: 0.02, points: [[0.4, 0.5]] };

describe('EZD-1113 rules', () => {
  it('AC-EZD-1113-1 a mask exists only once something is painted, and Fix waits for it', () => {
    expect(maskExists([])).toBe(false);
    expect(maskExists([{ size: 0.02, points: [] }])).toBe(false);
    expect(maskExists([STROKE])).toBe(true);
    const ready = { finished: true, online: true, busy: false };
    expect(canFix({ ...ready, strokes: [] })).toBe(false);
    expect(canFix({ ...ready, strokes: [STROKE] })).toBe(true);
    expect(canFix({ ...ready, online: false, strokes: [STROKE] })).toBe(false);
    expect(canFix({ ...ready, busy: true, strokes: [STROKE] })).toBe(false);
    expect(canFix({ ...ready, finished: false, strokes: [STROKE] })).toBe(false);
  });

  it('the brush is the same screen size at any zoom, kept as a fraction of the image width', () => {
    expect(MASK_BRUSH_PX).toBe(32);
    expect(brushFraction(800)).toBe(0.04);
    expect(brushFraction(1600)).toBe(0.02);
    expect(brushFraction(0)).toBe(0);
  });

  it('Rerun with tweak opens the Render setup with this render named; a new version opens its own page', () => {
    expect(rerunHref(P, R)).toBe(`/projects/${P}?view=render&rerun=${R}`);
    expect(renderHref(P, NEW)).toBe(`/projects/${P}/renders/${NEW}`);
  });
});

describe('EZD-1113 presses', () => {
  const base = `/api/projects/${P}/renders/${R}`;

  it('AC-EZD-1113-2 Fix starts the new render, uploads the mask at the guide size, then queues it', async () => {
    const tus = createFakeTus();
    const calls: { url: string; body: unknown }[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://storage.test/')) return tus.fetchImpl(input, init);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url, body });
      if (body.step === 'start')
        return Response.json(
          {
            renderId: NEW,
            renderNo: 4,
            maskUpload: { bucket: 'renders', path: `t/${P}/${NEW}/mask.png`, token: 'tok', url: 'https://storage.test/up' },
            frame: { width: 2400, height: 1600 },
          },
          { status: 201 },
        );
      return Response.json({ renderId: NEW, renderNo: 4, jobId: 'j' }, { status: 202 });
    }) as typeof fetch;
    const maskImage = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }));
    const id = await runFix({ base, strokes: [STROKE], instructions: '  plaster hood ', fetchImpl, maskImage });
    expect(id).toBe(NEW);
    expect(calls).toEqual([
      { url: `${base}/regenerate`, body: { mode: 'fix', step: 'start', instructions: 'plaster hood' } },
      { url: `${base}/regenerate`, body: { mode: 'fix', step: 'queue', renderId: NEW } },
    ]);
    expect(maskImage).toHaveBeenCalledWith([STROKE], { width: 2400, height: 1600 });
    expect(Array.from(tus.stored())).toEqual([1, 2, 3, 4]);
  });

  it('a fix with no typed instruction sends none; a refused start stops before any upload', async () => {
    const fetchImpl = vi.fn(async () => Response.json({}, { status: 403 })) as unknown as typeof fetch;
    const maskImage = vi.fn();
    await expect(runFix({ base, strokes: [STROKE], instructions: ' ', fetchImpl, maskImage })).rejects.toThrow(
      'http_403',
    );
    const [, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ mode: 'fix', step: 'start', instructions: null });
    expect(maskImage).not.toHaveBeenCalled();
  });

  it('AC-EZD-1113-2 Regenerate is one request and answers the new render', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ renderId: NEW, renderNo: 4, jobId: 'j' }, { status: 202 }),
    ) as unknown as typeof fetch;
    expect(await runRegenerate({ base, fetchImpl })).toBe(NEW);
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe(`${base}/regenerate`);
    expect(JSON.parse(String(init?.body))).toEqual({ mode: 'regenerate' });
  });
});

describe('EZD-1113 screen', () => {
  it('AC-EZD-1113-1 Fix marked area is drawn disabled with no mask; Regenerate and Change settings are there', () => {
    const m = screen(view());
    expect(tag(m, 'render-fix')).toMatch(/disabled=""/);
    expect(m).toContain('Fix marked area');
    expect(tag(m, 'render-regenerate')).not.toMatch(/disabled=""/);
    expect(m).toContain('>Regenerate<');
    expect(tag(m, 'render-rerun')).toContain(`href="/projects/${P}?view=render&amp;rerun=${R}"`);
    expect(tag(m, 'render-mark-area')).toMatch(/aria-label="Mark area to fix"/);
    // No mask yet: no instruction box and no estimate.
    expect(m).not.toContain('data-testid="render-fix-instruction"');
    expect(m).not.toContain('data-testid="render-mask"');
  });

  it("without the tier's render permission Mark area, Fix, Regenerate and Change settings are hidden", () => {
    const m = screen(view(), { canEdit: false });
    for (const id of ['render-mark-area', 'render-fix', 'render-regenerate', 'render-rerun', 'render-actions'])
      expect(m).not.toContain(`data-testid="${id}"`);
  });

  it('a render still running cannot be fixed or regenerated', () => {
    const m = screen(view({ status: 'running', previewUrl: null }));
    expect(tag(m, 'render-fix')).toMatch(/disabled=""/);
    expect(tag(m, 'render-regenerate')).toMatch(/disabled=""/);
    expect(m).not.toContain('data-testid="render-rerun"');
  });

  it('Compare to previous shows in the segment only when there is a previous render', () => {
    expect(screen(view())).not.toContain('data-testid="render-mode-compare"');
    const m = screen(view({ previous: { id: PREV, previewUrl: 'https://s/prev.jpg' } }));
    expect(tag(m, 'render-mode-compare')).toMatch(/role="radio"/);
    expect(m).toContain('>Compare<');
  });
});
