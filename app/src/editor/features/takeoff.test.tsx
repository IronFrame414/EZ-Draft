// EZD-1613 (S19 Decision 1 "Takeoff opens from a Takeoff item in the header Export menu and a Takeoff tab in the left
// panel on the Plan view"; Q-0664; vault/build/assumptions/EZD-1613.md Settled "Where it opens"): the Takeoff feature
// gives the left panel its tab content once the editor is ready, draws the table and its inspector only while the
// Takeoff tab is open on Plan, and the Export menu's opener opens the tab on Plan.
import { describe, expect, it, vi } from 'vitest';
import { openTakeoff, takeoffOpen, feature } from './takeoff';
import type { EditorFeatureContext, FeatureReady } from './types';

function ctxWith(tab: string, over: Partial<EditorFeatureContext> = {}) {
  const setTab = vi.fn();
  const set = vi.fn();
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    ready: {} as FeatureReady,
    shownView: 'plan',
    page: { view: { set } },
    own: new Map<string, unknown>([['versions', { tab, setTab }]]),
    ...over,
  } as unknown as EditorFeatureContext;
  return { ctx, setTab, set };
}

describe('EZD-1613 Takeoff feature', () => {
  it('the table and inspector show only while the Takeoff tab is open on Plan', () => {
    expect(takeoffOpen(ctxWith('takeoff').ctx)).toBe(true);
    expect(takeoffOpen(ctxWith('layers').ctx)).toBe(false);
    expect(takeoffOpen(ctxWith('takeoff', { shownView: '3d' }).ctx)).toBe(false);
    expect(feature.inspectorOver!(ctxWith('layers').ctx)).toBeNull();
    expect(feature.inspectorOver!(ctxWith('takeoff').ctx)).not.toBeNull();
    const table = feature.canvasItems![0]!;
    expect(table.part(ctxWith('versions').ctx)).toBeNull();
    expect(table.part(ctxWith('takeoff').ctx)).not.toBeNull();
    expect(table.part(ctxWith('takeoff', { ready: undefined }).ctx)).toBeNull();
    expect(feature.inspectorOver!(ctxWith('takeoff', { ready: undefined }).ctx)).toBeNull();
  });

  it('gives the left panel the Takeoff tab once the editor is ready', () => {
    expect(feature.leftPanelProps!(ctxWith('layers').ctx).takeoff).toBeTruthy();
    expect(feature.leftPanelProps!(ctxWith('layers', { ready: undefined }).ctx).takeoff).toBeNull();
  });

  it('the Export menu opener chooses Plan and opens the Takeoff tab', () => {
    const { ctx, setTab, set } = ctxWith('layers');
    openTakeoff(ctx);
    expect(set).toHaveBeenCalledWith('plan');
    expect(setTab).toHaveBeenCalledWith('takeoff');
  });
});
