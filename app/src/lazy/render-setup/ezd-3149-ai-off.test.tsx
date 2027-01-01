// EZD-3149 (AC-EZD-3149-2 "With the switch off, the Render view shows only the bundle controls (Cameras, Preview and
// Final, Render)"; spec_ref "the Style step, site photo angle ... are hidden while it is off"; server/renders/
// ai-switch.ts). The page passes aiRenders only while the server switch is on (app/(editor)/projects/[id]/page.tsx).
// Without it the Render tab opens on the bundle path even with dev hooks and render=ai, and a setup already on the AI
// path (a Rerun with tweak of an AI render sets it) still shows the Cameras panel, the bundle canvas and the Quality
// and Render inspector: no Angle panel, site photos, step bar or Style step. With aiRenders the AI path opens as before.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorFeatureContext, FeatureProps } from '../../editor/features/types';
import { initialSetup } from '../../editor/features/render';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { INITIAL_SETUP, type RenderSetupState } from './angle';
import { RenderPart } from './RenderPart';

const PROJECT = '11111111-1111-4111-8111-111111111111';

function ctxOf(setup: ReturnType<typeof createValueStore<RenderSetupState>>, props: FeatureProps): EditorFeatureContext {
  return {
    projectId: PROJECT,
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: false,
    defaults: null,
    canManageDefaults: false,
    own: new Map<string, unknown>([['render', { setup }]]),
    props,
  };
}

function html(part: 'canvas' | 'left' | 'status' | 'inspector', state: RenderSetupState, props: FeatureProps) {
  const setup = createValueStore<RenderSetupState>(state);
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <RenderPart ctx={ctxOf(setup, props)} part={part} />
    </MessagesProvider>,
  );
}

const AI: RenderSetupState = { ...INITIAL_SETUP, path: 'ai' };
// The Style step's state on the AI path (an angle chosen, as a Rerun with tweak leaves it).
const AI_STYLE: RenderSetupState = {
  ...AI,
  step: 'style',
  angle: {
    kind: 'camera',
    source: 'model',
    camera: {
      mode: 'orbit',
      position: [0, -200, 60],
      target: [0, 0, 40],
      up: [0, 0, 1],
      fov: 50,
      halfHeight: null,
      eyeHeight: null,
    },
    still: null,
  },
};

beforeEach(() => {
  // The setup's reads (saved views, photos, tiers) are answered empty; none is awaited by a static render.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ tiers: [], views: [], photos: [] }), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EZD-3149 the Render tab with AI client renders off', () => {
  it('AC-EZD-3149-2 a setup on the AI path shows the Cameras panel, not the Angle panel or site photos', () => {
    const left = html('left', AI, { devHooks: true });
    expect(left).toContain('data-testid="render-cameras-panel"');
    expect(left).not.toContain('data-testid="render-angle-panel"');
    expect(left).not.toContain('render-photo');
  });

  it('AC-EZD-3149-2 the canvas is the bundle canvas, with no step bar (Angle, Style, Generate)', () => {
    const canvas = html('canvas', AI_STYLE, { devHooks: true });
    expect(canvas).toContain('data-path="bundle"');
    expect(canvas).not.toContain('data-testid="render-steps"');
  });

  it('AC-EZD-3149-2 the inspector is Quality and Render, with no Style step', () => {
    const inspector = html('inspector', AI_STYLE, { devHooks: true });
    expect(inspector).toContain('data-testid="render-bundle-panel"');
    expect(inspector).not.toContain('data-testid="render-style-panel"');
    const status = html('status', AI_STYLE, { devHooks: true });
    expect(status).not.toContain('data-testid="render-status-style"');
    expect(status).not.toContain('data-testid="render-status-allowance"');
  });

  it('AC-EZD-3149-2 with aiRenders (the switch on) the AI path shows as before', () => {
    const on = { devHooks: true, aiRenders: true };
    const left = html('left', AI, on);
    expect(left).toContain('data-testid="render-angle-panel"');
    expect(left).not.toContain('data-testid="render-cameras-panel"');
    expect(html('canvas', AI_STYLE, on)).toContain('data-testid="render-steps"');
    expect(html('inspector', AI_STYLE, on)).toContain('data-testid="render-style-panel"');
    // The bundle path stays the default with the switch on.
    expect(html('left', INITIAL_SETUP, on)).toContain('data-testid="render-cameras-panel"');
  });
});

describe('EZD-3149 the Render tab opens on the AI path only with the switch on', () => {
  const withAddress = (search: string) => vi.stubGlobal('window', { location: { search } });
  const ctx = (props: FeatureProps) => ctxOf(createValueStore(INITIAL_SETUP), props);

  it('AC-EZD-3149-2 render=ai with dev hooks but no aiRenders opens the bundle path', () => {
    withAddress('?render=ai');
    expect(initialSetup(ctx({ devHooks: true })).path).toBeUndefined();
    expect(initialSetup(ctx({ devHooks: true, aiRenders: false })).path).toBeUndefined();
  });

  it('with aiRenders and dev hooks, render=ai opens the AI path (the existing AI render tests)', () => {
    withAddress('?render=ai');
    expect(initialSetup(ctx({ devHooks: true, aiRenders: true })).path).toBe('ai');
    withAddress('');
    expect(initialSetup(ctx({ devHooks: true, aiRenders: true })).path).toBeUndefined();
  });
});
