// EZD-1111 (AC-EZD-1111-1 "Before and Split are disabled for a render with no site photo"; AC-EZD-1111-2 "opening a
// render requests the preview, not the full file"; S08b Controls segment, Zoom, Filmstrip thumbnail, New render,
// Metadata rows "Cost hidden without See company costs"; S08b Data shown "Render code: room letter plus a two-digit
// sequence per room (K-01, F-01, B-01)", "version (3 of 3)"; S08b Validation label; board S08bRenderView "K-01 · Render 3
// of 3 · Photoreal", "Working copy", "Not modeled in render"; phase-11 EZD-1111 "thumbnails only, off-screen tiles loaded
// lazily", "the full file loads only above 100% zoom"). The rules and the screen's markup on first draw. The zoom and
// the full file's request are driven in app/e2e/render-view.spec.ts (no DOM test environment here).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderView } from '../../../../../../server/renders/view';
import { formatCode, modeEnabled, needsFull, zoomIn, zoomOut, ZOOM_FIT } from './render-view';
import { RenderViewScreen } from './RenderViewScreen';

const html = (node: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const PREVIEW = `https://s/storage/v1/object/sign/renders/t/${P}/${R}/1600.jpg?token=a`;

const view = (over: Partial<RenderView> = {}): RenderView => ({
  id: R,
  projectId: P,
  code: 'K01',
  name: 'Kitchen from family room',
  renderNo: 7,
  version: 3,
  versionCount: 3,
  tier: 'photoreal',
  status: 'needs_review',
  modelChanged: false,
  errorText: null,
  style: 'Bright transitional',
  instructions: 'Pendants on',
  modelLabel: null,
  option: { label: 'B', name: 'Three beams' },
  createdAt: '2026-10-08T15:58:00Z',
  createdBy: 'Josh Bishop',
  previewUrl: PREVIEW,
  hasFull: true,
  hasSitePhoto: false,
  beforeUrl: null,
  modelUrl: `https://s/storage/v1/object/sign/renders/t/${P}/${R}/guide.png?token=b`,
  filmstrip: [
    { id: R, code: 'K01', version: 3, status: 'needs_review', thumbUrl: 'https://s/k3.jpg' },
    { id: 'r2', code: 'K01', version: 2, status: 'approved', thumbUrl: 'https://s/k2.jpg' },
    { id: 'r3', code: 'F01', version: 1, status: 'running', thumbUrl: null },
  ],
  selections: [
    { row: 'countertop_edge', value: 'Half bullnose', status: 'open' },
    { row: 'cabinet_finish', value: 'Shaker, Midnight', status: 'open' },
    { row: 'hardware', value: null, status: 'open' },
    { row: 'grout', value: null, status: 'open' },
  ],
  comments: [],
  ...over,
});

const screen = (v: RenderView, o: { canEdit?: boolean; canRender?: boolean; fetchImpl?: typeof fetch } = {}) =>
  html(
    <RenderViewScreen
      view={v}
      project={{ name: 'Kitchen remodel', clientName: 'Hendricks residence' }}
      canEdit={o.canEdit ?? false}
      canRender={o.canRender ?? false}
      fetchImpl={o.fetchImpl ?? (vi.fn() as never)}
    />,
  );

/** The opening tag of the element with this data-testid. */
const tag = (markup: string, testId: string): string => {
  const m = markup.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  if (m === null) throw new Error(`no ${testId}`);
  return m[0];
};

describe('EZD-1111 Render view', () => {
  it('AC-EZD-1111-1: Before and Split are disabled for a render with no site photo', () => {
    const out = screen(view({ hasSitePhoto: false, beforeUrl: null }));
    expect(tag(out, 'render-mode-before')).toContain('disabled');
    expect(tag(out, 'render-mode-split')).toContain('disabled');
    expect(tag(out, 'render-mode-render')).not.toContain('disabled');
    expect(tag(out, 'render-mode-render')).toContain('aria-checked="true"');
    expect(tag(out, 'render-mode-before')).toContain('title="No site photo for this render"');
    expect(modeEnabled('before', { hasSitePhoto: false, beforeUrl: null, modelUrl: null, previewUrl: PREVIEW })).toBe(
      false,
    );
    expect(modeEnabled('split', { hasSitePhoto: false, beforeUrl: null, modelUrl: null, previewUrl: PREVIEW })).toBe(
      false,
    );
  });

  it('AC-EZD-1111-1: with a site photo, Before and Split are enabled', () => {
    const out = screen(view({ hasSitePhoto: true, beforeUrl: 'https://s/photo.jpg' }));
    expect(tag(out, 'render-mode-before')).not.toContain('disabled');
    expect(tag(out, 'render-mode-split')).not.toContain('disabled');
  });

  it('S08b Controls Model: the model image from the same camera; off when the render has none', () => {
    expect(tag(screen(view()), 'render-mode-model')).not.toContain('disabled');
    expect(tag(screen(view({ modelUrl: null })), 'render-mode-model')).toContain('disabled');
  });

  it('AC-EZD-1111-2: opening shows the 1600 px preview and asks for nothing else', () => {
    const fetchImpl = vi.fn();
    const out = screen(view(), { fetchImpl: fetchImpl as never });
    const img = tag(out, 'render-image');
    expect(img).toContain(`src="${PREVIEW.replace(/&/g, '&amp;')}"`);
    expect(out).not.toContain('full.');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(tag(out, 'render-zoom-value')).toContain('>');
    expect(out).toContain('>100%<');
  });

  it('phase-11 EZD-1111: the full file is wanted only above 100% zoom; the zoom steps', () => {
    expect(ZOOM_FIT).toBe(100);
    expect(needsFull(100)).toBe(false);
    expect(needsFull(75)).toBe(false);
    expect(needsFull(125)).toBe(true);
    expect(zoomIn(100)).toBe(125);
    expect(zoomOut(100)).toBe(75);
    expect(zoomIn(400)).toBe(400);
    expect(zoomOut(50)).toBe(50);
  });

  it('S08b Data shown: code K-01, "Render 3 of 3", tier, name and the label on the image', () => {
    expect(formatCode('K01')).toBe('K-01');
    expect(formatCode(null)).toBeNull();
    const out = screen(view());
    expect(out).toContain('K-01 · Render 3 of 3 · Photoreal');
    expect(tag(out, 'render-title')).toBeDefined();
    expect(out).toContain('Kitchen from family room');
    expect(out).toContain('AI rendering · For illustration; drawings govern');
    expect(tag(out, 'render-status')).toContain('data-tone="review"');
    expect(out).toContain('>Needs review<');
  });

  it('S08b Metadata rows: model, option, style, instruction, generated; cost only when sent', () => {
    const without = screen(view());
    expect(without).toContain('Working copy');
    expect(without).toContain('B · Three beams');
    expect(without).toContain('Bright transitional');
    expect(without).toContain('Pendants on');
    expect(without).toContain('Josh Bishop');
    expect(without).not.toContain('data-testid="render-meta-cost"');
    const withCost = screen(view({ costUsd: 0.14 }));
    expect(tag(withCost, 'render-meta-cost')).toBeDefined();
    expect(withCost).toContain('$0.14');
    expect(screen(view({ option: null }))).toContain('Base model');
  });

  it('S08b Selections block: the rows, "Not modeled in render", not chosen ones marked', () => {
    const out = screen(view());
    expect(out).toContain('Not modeled in render');
    expect(out).toContain('Half bullnose');
    expect(out).toContain('Shaker, Midnight');
    expect(out.match(/data-testid="render-selection"/g)).toHaveLength(4);
    expect(out).toContain('Not chosen');
  });

  it('S08b Filmstrip: thumbnails loaded lazily, code and version labels, current highlighted', () => {
    const out = screen(view());
    const imgs = out.match(/<img[^>]*src="https:\/\/s\/k[23]\.jpg"[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(2);
    for (const i of imgs) expect(i).toContain('loading="lazy"');
    expect(out).toContain('K-01 · 3');
    expect(out).toContain('K-01 · 2');
    expect(out).toContain('F-01 · 1');
    const tiles = out.match(/<a[^>]*data-testid="render-tile"[^>]*>/g) ?? [];
    expect(tiles).toHaveLength(3);
    expect(tiles[0]).toContain('aria-current="page"');
    expect(tiles[1]).not.toContain('aria-current');
    expect(tiles[1]).toContain(`href="/projects/${P}/renders/r2"`);
  });

  it('S08b Permissions: New render and the code edit show only with a render switch', () => {
    const none = screen(view());
    expect(none).not.toContain('data-testid="render-new"');
    expect(none).not.toContain('data-testid="render-edit-label"');
    const all = screen(view(), { canEdit: true, canRender: true });
    expect(tag(all, 'render-new')).toContain(`href="/projects/${P}?view=render"`);
    expect(all).toContain('New render');
    expect(tag(all, 'render-edit-label')).toBeDefined();
  });

  it('S08b States: a running render shows progress, no image, and the controls are off', () => {
    const out = screen(view({ status: 'running', previewUrl: null }));
    expect(out).not.toContain('data-testid="render-image"');
    expect(tag(out, 'render-view-state')).toContain('role="status"');
    expect(out).toContain('Rendering…');
    expect(tag(out, 'render-mode-render')).toContain('disabled');
    expect(tag(out, 'render-zoom-in')).toContain('disabled');
  });

  it('S08b States: a failed render shows the error with Retry for a member who may render', () => {
    const out = screen(view({ status: 'failed', previewUrl: null, errorText: 'handler_failed' }), {
      canEdit: true,
    });
    expect(out).toContain("Didn&#x27;t finish. Not charged.");
    expect(tag(out, 'render-view-retry')).toBeDefined();
    expect(screen(view({ status: 'failed', previewUrl: null }))).not.toContain('render-view-retry');
  });
});
