// EZD-1213 (AC-EZD-1213-1 "Send image is absent on a render that is not client-ready"; vault/build/assumptions/
// EZD-1213.md Settled "Recipient, permission, states": "Send image and Copy link show only on a client-ready render and
// only with Send to client; both are disabled offline", "AC added" AC-EZD-1213-4 "no Send to client means no Send image
// or Copy link", AC-EZD-1213-1 tested for needs review, approved, rejected, outdated and hidden; S08b Controls Send image,
// Copy link). The rule and the screen's first draw; the presses are driven in app/e2e/render-send.spec.ts (no DOM test
// environment here).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../../../../../lib/messages';
import { catalogFor } from '../../../../../../server/messages/catalog';
import type { RenderView } from '../../../../../../server/renders/view';
import { sendHref, sendImageShown } from './render-view';
import { RenderViewScreen } from './RenderViewScreen';
import { SendImage } from './SendImage';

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
  status: 'client_ready',
  modelChanged: false,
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

const wrap = (node: ReactElement) =>
  renderToStaticMarkup(
    (
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        {node}
      </MessagesProvider>
    ) as ReactElement,
  );

const screen = (v: RenderView, canSend: boolean) =>
  wrap(
    <RenderViewScreen
      view={v}
      project={null}
      canEdit={false}
      canRender={false}
      canApprove
      canMarkReady
      canSend={canSend}
      fetchImpl={vi.fn() as never}
    />,
  );

const tag = (markup: string, testId: string): string => {
  const m = markup.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`));
  if (m === null) throw new Error(`no ${testId}`);
  return m[0];
};

const NOT_READY = ['needs_review', 'approved', 'rejected', 'outdated', 'hidden'] as const;

describe('EZD-1213 Send image and Copy link', () => {
  it('AC-EZD-1213-1 the rule: only a client-ready render, only with Send to client', () => {
    expect(sendImageShown({ status: 'client_ready', canSend: true })).toBe(true);
    for (const status of NOT_READY)
      expect(sendImageShown({ status, canSend: true }), status).toBe(false);
    for (const status of ['pending', 'running', 'failed'] as const)
      expect(sendImageShown({ status, canSend: true }), status).toBe(false);
    expect(sendImageShown({ status: 'client_ready', canSend: false })).toBe(false);
  });

  it.each(NOT_READY)('AC-EZD-1213-1 a %s render shows no Send image and no Copy link', (status) => {
    const html = screen(view({ status }), true);
    expect(html).not.toContain('data-testid="render-send-image"');
    expect(html).not.toContain('data-testid="render-copy-link"');
    expect(html).not.toContain('>Send image<');
  });

  it('a client-ready render shows Send image with Copy link beside it, with the spec words', () => {
    const html = screen(view(), true);
    expect(tag(html, 'render-send-image')).not.toContain('disabled');
    expect(tag(html, 'render-copy-link')).not.toContain('disabled');
    expect(html).toContain('Send image');
    expect(html).toContain('Copy link');
    expect(html.indexOf('render-send-image')).toBeLessThan(html.indexOf('render-copy-link'));
  });

  it('AC-EZD-1213-4 without Send to client there is no Send image or Copy link', () => {
    const html = screen(view(), false);
    expect(html).not.toContain('data-testid="render-send"');
    expect(html).not.toContain('Send image');
  });

  it('both are disabled offline', () => {
    const html = wrap(
      <SendImage
        projectId={P}
        renderId={R}
        status="client_ready"
        canSend
        online={false}
        fetchImpl={vi.fn() as never}
      />,
    );
    expect(tag(html, 'render-send-image')).toContain('disabled');
    expect(tag(html, 'render-copy-link')).toContain('disabled');
  });

  it('posts to the render send route', () => {
    expect(sendHref(P, R)).toBe(`/api/projects/${P}/renders/${R}/send`);
  });
});
