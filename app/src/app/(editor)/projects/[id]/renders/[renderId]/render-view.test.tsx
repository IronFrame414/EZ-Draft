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
import {
  approvalControls,
  formatCode,
  modeEnabled,
  needsFull,
  zoomIn,
  zoomOut,
  ZOOM_FIT,
} from './render-view';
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

// EZD-1114 (S08b Controls Approve "Step 1 ... The button then becomes Mark client-ready", Mark client-ready "Disabled
// while a 'Model changed' choice is pending", Reject, Hide from client, Client visibility note "Hidden from client until
// client-ready ... Changes to 'Visible to client' after Mark client-ready"; S08b Permissions "Approve, Reject: Approve
// renders. Mark client-ready, Hide from client: Mark client-ready", "Controls a user lacks permission for are hidden";
// board S08bRenderView "1 Approve", "2 Mark client-ready" disabled "Available after Approve", "Hidden from client until
// marked client-ready").
describe('EZD-1114 two-step approval', () => {
  const both = { canApprove: true, canMarkReady: true, modelChanged: false };
  const approval = (
    v: RenderView,
    o: { canApprove?: boolean; canMarkReady?: boolean; fetchImpl?: typeof fetch } = {},
  ) =>
    html(
      <RenderViewScreen
        view={v}
        project={null}
        canEdit={false}
        canRender={false}
        canApprove={o.canApprove ?? false}
        canMarkReady={o.canMarkReady ?? false}
        fetchImpl={o.fetchImpl ?? (vi.fn() as never)}
      />,
    );

  it('the controls follow the status: Approve first, then Mark client-ready', () => {
    expect(approvalControls({ ...both, status: 'needs_review' })).toEqual({
      approve: 'enabled',
      markReady: 'waiting',
      reject: true,
      hide: false,
      visibleToClient: false,
    });
    expect(approvalControls({ ...both, status: 'approved' })).toEqual({
      approve: 'done',
      markReady: 'enabled',
      reject: false,
      hide: false,
      visibleToClient: false,
    });
    expect(approvalControls({ ...both, status: 'client_ready' })).toEqual({
      approve: 'done',
      markReady: 'done',
      reject: false,
      hide: true,
      visibleToClient: true,
    });
    // Client-ready <-> Hidden.
    expect(approvalControls({ ...both, status: 'hidden' }).markReady).toBe('enabled');
    expect(approvalControls({ ...both, status: 'hidden' }).visibleToClient).toBe(false);
    // Rejected is final; unfinished renders have no approval.
    for (const status of ['rejected', 'pending', 'running', 'failed', 'outdated'] as const) {
      expect(approvalControls({ ...both, status })).toEqual({
        approve: 'hidden',
        markReady: 'hidden',
        reject: false,
        hide: false,
        visibleToClient: false,
      });
    }
  });

  it('Mark client-ready is disabled while a Model changed choice is pending', () => {
    expect(approvalControls({ ...both, status: 'approved', modelChanged: true }).markReady).toBe('blocked');
    const out = approval(view({ status: 'approved', modelChanged: true }), { canApprove: true, canMarkReady: true });
    expect(tag(out, 'render-mark-ready')).toContain('disabled');
  });

  it('controls the member lacks are hidden', () => {
    expect(approvalControls({ ...both, canApprove: false, status: 'needs_review' })).toMatchObject({
      approve: 'hidden',
      reject: false,
    });
    expect(approvalControls({ ...both, canMarkReady: false, status: 'client_ready' })).toMatchObject({
      markReady: 'hidden',
      hide: false,
    });
    const none = approval(view());
    expect(none).not.toContain('data-testid="render-approval"');
    expect(none).not.toContain('data-testid="render-approve"');
    expect(none).not.toContain('data-testid="render-reject"');
  });

  it('Needs review: "1 Approve" and Reject, "2 Mark client-ready" disabled until Approve, hidden from the client', () => {
    const out = approval(view({ status: 'needs_review' }), { canApprove: true, canMarkReady: true });
    expect(tag(out, 'render-approve')).not.toContain('disabled');
    expect(out).toMatch(/data-testid="render-approve"[^>]*>.*?1<\/span>.*?Approve<\/button>/);
    expect(tag(out, 'render-mark-ready')).toContain('disabled');
    expect(tag(out, 'render-mark-ready')).toContain('title="Available after Approve"');
    expect(out).toContain('Mark client-ready');
    expect(tag(out, 'render-reject')).toBeDefined();
    expect(out).not.toContain('data-testid="render-hide"');
    expect(out).toContain('Hidden from client until marked client-ready');
    expect(tag(out, 'render-status')).toBeDefined();
    expect(out).toContain('Needs review');
  });

  it('Approved: Mark client-ready is the press', () => {
    const out = approval(view({ status: 'approved' }), { canApprove: true, canMarkReady: true });
    expect(tag(out, 'render-approve')).toContain('disabled');
    expect(tag(out, 'render-mark-ready')).not.toContain('disabled');
    expect(out).not.toContain('data-testid="render-reject"');
    expect(out).toContain('Hidden from client until marked client-ready');
  });

  it('Client-ready: visible to client, with Hide from client', () => {
    const out = approval(view({ status: 'client_ready' }), { canApprove: true, canMarkReady: true });
    expect(out).toContain('Visible to client');
    expect(out).not.toContain('Hidden from client until marked client-ready');
    expect(tag(out, 'render-hide')).toBeDefined();
    expect(out).toContain('Hide from client');
    expect(tag(out, 'render-mark-ready')).toContain('disabled');
  });

  it('Data shown: approved by and client-ready by, once set', () => {
    const none = approval(view({ status: 'needs_review' }));
    expect(none).not.toContain('data-testid="render-meta-approved"');
    expect(none).not.toContain('data-testid="render-meta-client-ready"');
    const out = approval(
      view({
        status: 'client_ready',
        approval: {
          approvedAt: '2026-10-08T16:10:00Z',
          approvedBy: 'Josh Bishop',
          clientReadyAt: '2026-10-08T16:20:00Z',
          clientReadyBy: 'Dana Reyes',
        },
      }),
    );
    expect(out).toMatch(/data-testid="render-meta-approved"[\s\S]*?Approved[\s\S]*?Josh Bishop/);
    expect(out).toMatch(/data-testid="render-meta-client-ready"[\s\S]*?Client-ready[\s\S]*?Dana Reyes/);
  });

  it('Rejected: no approval presses, still hidden from the client', () => {
    const out = approval(view({ status: 'rejected' }), { canApprove: true, canMarkReady: true });
    expect(out).not.toContain('data-testid="render-approval"');
    expect(out).toContain('Hidden from client until marked client-ready');
  });
});

// EZD-1116 (S08b Controls Download "Downloads the full-resolution image with the 'For illustration; drawings govern'
// label burned in", "Export; hidden without it"; S08b Permissions "Download: Export").
describe('EZD-1116 Download', () => {
  const withDownload = (v: RenderView, canDownload: boolean) =>
    html(
      <RenderViewScreen
        view={v}
        project={{ name: 'Kitchen remodel', clientName: 'Hendricks residence' }}
        canEdit={false}
        canRender={false}
        canDownload={canDownload}
      />,
    );

  it('with Export: a download link to the labeled full file', () => {
    const out = withDownload(view(), true);
    expect(out).toContain('data-testid="render-download"');
    expect(out).toContain(`href="/api/projects/${P}/renders/${R}/download"`);
    expect(out).toContain('aria-label="Download"');
    expect(out).toMatch(/<a [^>]*download=""[^>]*data-testid="render-download"/);
  });

  it('hidden without Export', () => {
    expect(withDownload(view(), false)).not.toContain('render-download');
  });

  it('disabled while the render has no full file (running)', () => {
    const out = withDownload(view({ status: 'running', hasFull: false, previewUrl: null }), true);
    expect(out).toMatch(/<button [^>]*disabled=""[^>]*data-testid="render-download"/);
    expect(out).not.toContain('/download"');
  });
});

// EZD-1117 (board S08b inspector "Cost $0.14", "Allowance left $42.36 · auto-refills"; vault/build/assumptions/
// EZD-1117.md Settled "Where Allowance left shows": hidden without See company costs, which the page decides).
describe('EZD-1117 Render view allowance left', () => {
  it('shows "Allowance left" with "$42.36 · auto-refills" under Cost when the page sends it', () => {
    const out = html(
      <RenderViewScreen
        view={view({ costUsd: 0.14 })}
        project={{ name: 'Kitchen remodel', clientName: 'Hendricks residence' }}
        canEdit={false}
        canRender={false}
        allowanceLeftUsd={42.36}
        fetchImpl={vi.fn() as never}
      />,
    );
    expect(tag(out, 'render-meta-allowance')).toBeDefined();
    expect(out).toContain('Allowance left');
    expect(out).toContain('$42.36 · auto-refills');
    expect(out.indexOf('render-meta-cost')).toBeLessThan(out.indexOf('render-meta-allowance'));
  });

  it('no row without the figure', () => {
    const out = screen(view({ costUsd: 0.14 }));
    expect(out).not.toContain('render-meta-allowance');
    expect(out).not.toContain('Allowance left');
  });
});

// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6: statuses Queued, Rendering, Done; "A failure retries
// once, then shows Failed with the error"; AC-EZD-3143-4 "The four words shown are exactly Queued, Rendering, Done and
// Failed"). A bundle render's status pill and its failed state.
describe('EZD-3143 a bundle render in the Render view', () => {
  const pill = (out: string) => /data-testid="render-status"[^>]*>([^<]*)</.exec(out)?.[1];

  it('AC-EZD-3143-4 the status reads exactly Queued, Rendering, Done and Failed', () => {
    const shown = (['pending', 'running', 'needs_review', 'failed'] as const).map((status) =>
      pill(
        screen(
          view({
            status,
            bundle: true,
            previewUrl: status === 'needs_review' ? PREVIEW : null,
            errorText: status === 'failed' ? 'runner_failed' : null,
          }),
        ),
      ),
    );
    expect(shown).toEqual(['Queued', 'Rendering', 'Done', 'Failed']);
  });

  it('the approval flow after Done keeps its words; an AI render keeps Needs review', () => {
    expect(pill(screen(view({ status: 'approved', bundle: true })))).toBe('Approved');
    expect(pill(screen(view({ status: 'needs_review' })))).toBe('Needs review');
  });

  it('AC-EZD-3143-1 a failed bundle render shows the message for its code, with Retry', () => {
    const out = screen(view({ status: 'failed', bundle: true, previewUrl: null, errorText: 'lease_expired' }), {
      canEdit: true,
    });
    expect(out).toContain('The render worker stopped responding.');
    expect(out).not.toContain('Not charged');
    expect(tag(out, 'render-view-retry')).toBeDefined();
    const other = screen(view({ status: 'failed', bundle: true, previewUrl: null, errorText: 'something_else' }));
    expect(other).toContain('The render didn&#x27;t finish.');
  });

  it('a queued bundle render says Queued in the image area', () => {
    const out = screen(view({ status: 'pending', bundle: true, previewUrl: null }));
    expect(out).toMatch(/data-testid="render-view-state"[^>]*><span>Queued</);
  });
});

// EZD-3145 AC-EZD-3145-2: a bundle render's Render view shows its quality level in place of the tier and no dollar
// amount (its cost, the allowance left and the Fix estimate), even with See company costs.
describe('EZD-3145 a bundle render in the Render view', () => {
  const bundleScreen = (v: RenderView) =>
    html(
      <RenderViewScreen
        view={v}
        project={{ name: 'Kitchen remodel', clientName: 'Hendricks residence' }}
        canEdit
        canRender
        fixCostUsd={0.14}
        allowanceLeftUsd={49.98}
        fetchImpl={vi.fn() as never}
      />,
    );
  const subtitle = (markup: string) =>
    (markup.match(/data-testid="render-subtitle"[^>]*>([^<]*)</)?.[1] ?? '').replace(/&#x27;/g, "'");

  for (const [quality, name] of [
    ['preview', 'Preview'],
    ['final', 'Final'],
  ] as const) {
    it(`a ${name} render reads ${name} where the tier was, with no tier name or dollars`, () => {
      const markup = bundleScreen(view({ tier: 'photoreal', bundle: true, quality, costUsd: 0.14 }));
      expect(subtitle(markup)).toBe(`K-01 · Render 3 of 3 · ${name}`);
      const text = markup.replace(/<[^>]+>/g, ' ');
      expect(text).not.toContain('Photoreal');
      expect(text).not.toContain('$');
      expect(markup).not.toContain('render-meta-cost');
      expect(markup).not.toContain('render-meta-allowance');
      expect(markup).not.toContain('render-fix-cost');
    });
  }

  it('an AI render keeps its tier and, with See company costs, its cost', () => {
    const markup = bundleScreen(view({ tier: 'photoreal', costUsd: 0.14 }));
    expect(subtitle(markup)).toBe('K-01 · Render 3 of 3 · Photoreal');
    expect(markup).toContain('render-meta-cost');
  });
});
