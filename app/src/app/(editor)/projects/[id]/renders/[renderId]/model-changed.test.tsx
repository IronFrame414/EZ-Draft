// EZD-1115 (S08b Controls "Model changed choice (not in mockup) | Inspector banner, when the badge is set | Keep as-is /
// Mark outdated / Hide from client until re-rendered, for this render. | Mark client-ready."; S08b Controls Mark
// client-ready "Disabled while a 'Model changed' choice is pending"; S08b States "Model changed: ... badge and banner
// with Keep as-is / Mark outdated / Hide from client"; S08b Permissions "controls a user lacks permission for are
// hidden"; vault/build/assumptions/EZD-1115.md Settled "Choice per render"). The rule and the screen's first draw; the
// presses are driven in app/e2e/render-model-change.spec.ts (no DOM test environment here).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderView } from '../../../../../../server/renders/view';
import { modelChangeChoice } from './render-view';
import { RenderViewScreen } from './RenderViewScreen';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';

const view = (over: Partial<RenderView> = {}): RenderView => ({
  id: R,
  projectId: P,
  code: 'K01',
  name: 'Kitchen from family room',
  renderNo: 7,
  version: 1,
  versionCount: 1,
  tier: 'photoreal',
  status: 'approved',
  modelChanged: true,
  errorText: null,
  style: null,
  instructions: null,
  modelLabel: null,
  option: null,
  createdAt: '2026-10-08T15:58:00Z',
  createdBy: 'Josh Bishop',
  previewUrl: `https://s/storage/v1/object/sign/renders/t/${P}/${R}/1600.jpg?token=a`,
  hasFull: true,
  hasSitePhoto: false,
  beforeUrl: null,
  modelUrl: null,
  filmstrip: [],
  selections: [],
  comments: [],
  ...over,
});

const screen = (v: RenderView, canMarkReady: boolean) =>
  renderToStaticMarkup(
    (
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <RenderViewScreen
          view={v}
          project={null}
          canEdit={false}
          canRender={false}
          canApprove
          canMarkReady={canMarkReady}
          fetchImpl={vi.fn() as never}
        />
      </MessagesProvider>
    ) as ReactElement,
  );

const tag = (markup: string, testId: string): string => {
  const m = markup.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  if (m === null) throw new Error(`no ${testId}`);
  return m[0];
};

describe('EZD-1115 Model changed choice', () => {
  it('shows while the badge is set on an approved or client-ready render, to a member with Mark client-ready', () => {
    for (const status of ['approved', 'client_ready'] as const)
      expect(modelChangeChoice({ status, modelChanged: true, canMarkReady: true }), status).toBe(true);
    expect(modelChangeChoice({ status: 'approved', modelChanged: false, canMarkReady: true })).toBe(false);
    expect(modelChangeChoice({ status: 'approved', modelChanged: true, canMarkReady: false })).toBe(false);
    // Hidden by the choice: the badge stays, the choice is made.
    for (const status of ['hidden', 'outdated', 'needs_review', 'rejected'] as const)
      expect(modelChangeChoice({ status, modelChanged: true, canMarkReady: true }), status).toBe(false);
  });

  it('the badge and the banner with its three choices; Mark client-ready is disabled', () => {
    const out = screen(view(), true);
    expect(out).toContain('data-testid="render-model-changed"');
    expect(tag(out, 'render-model-change')).toContain('role="status"');
    expect(out).toContain('An object or finish in this view changed since this render was made.');
    const label = (id: string) => {
      const m = out.match(new RegExp(`data-testid="${id}"[^>]*>([^<]*)<`));
      return m?.[1];
    };
    expect(label('render-model-change-keep')).toBe('Keep as-is');
    expect(label('render-model-change-outdated')).toBe('Mark outdated');
    expect(label('render-model-change-hide')).toBe('Hide from client until re-rendered');
    expect(tag(out, 'render-mark-ready')).toContain('disabled');
    expect(tag(out, 'render-mark-ready')).toContain('title="Choose what to do about the model change first"');
  });

  it('no banner without Mark client-ready, without the badge, or on a hidden render', () => {
    expect(screen(view(), false)).not.toContain('data-testid="render-model-change"');
    expect(screen(view({ modelChanged: false }), true)).not.toContain('data-testid="render-model-change"');
    const hidden = screen(view({ status: 'hidden' }), true);
    expect(hidden).not.toContain('data-testid="render-model-change"');
    expect(hidden).toContain('data-testid="render-model-changed"');
    expect(tag(hidden, 'render-mark-ready')).toContain('disabled');
  });

  // EZD-3146 (2.5D build spec "Image rules"; AC-EZD-3146-3): the viewer's Out of date mark comes from the read, not the
  // choice: it shows with Model changed cleared (Keep as-is) and on any status.
  it('EZD-3146 the viewer shows "Out of date" from the read, with or without the Model changed badge', () => {
    for (const over of [{ modelChanged: false }, { modelChanged: true }, { status: 'needs_review' as const }]) {
      const out = screen(view({ ...over, outOfDate: true }), true);
      expect(out, JSON.stringify(over)).toMatch(/data-testid="render-out-of-date"[^>]*>Out of date</);
    }
    expect(screen(view({ outOfDate: false }), true)).not.toContain('render-out-of-date');
    expect(screen(view({ modelChanged: false, outOfDate: false }), true)).not.toContain('Out of date');
  });
});
