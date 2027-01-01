// EZD-1613 (S19 Decision 1 "Takeoff opens from a Takeoff item in the header Export menu"; vault/build/assumptions/
// EZD-1613.md Settled "Where it opens"), changed by EZD-3068 (2.5D build spec "Screen layout": header tabs "Plan,
// Elevation, 3D, Sheets, Render, Takeoff"; AC-EZD-3068-2): Takeoff is the header's last tab, a screen that covers the
// plan, not a left panel tab. Its panel, table and inspector draw in the screen's places once the editor is ready, and
// the Export menu's opener chooses the Takeoff tab.
import { describe, expect, it, vi } from 'vitest';
import { openTakeoff, takeoffOpen, feature, TAKEOFF_RAIL } from './takeoff';
import type { EditorFeatureContext, FeatureReady } from './types';

function ctxWith(over: Partial<EditorFeatureContext> = {}) {
  const set = vi.fn();
  const notify = vi.fn();
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    ready: {} as FeatureReady,
    planUp: true,
    chosenView: 'takeoff',
    shownView: 'takeoff',
    page: { view: { set }, viewPressed: { notify } },
    own: new Map<string, unknown>(),
    ...over,
  } as unknown as EditorFeatureContext;
  return { ctx, set, notify };
}

describe('EZD-3068 Takeoff header tab', () => {
  it('is a header tab "takeoff", listed once the plan canvas is up, that hides the plan (kept mounted)', () => {
    const screen = feature.screen!;
    expect(screen.view).toBe('takeoff');
    expect(screen.available!(ctxWith().ctx)).toBe(true);
    expect(screen.available!(ctxWith({ planUp: false }).ctx)).toBe(false);
    expect(screen.hidesPlan).toBe(true);
  });

  it('shows only while its tab is chosen and the editor is ready', () => {
    const screen = feature.screen!;
    expect(screen.shows(ctxWith().ctx)).toBe(true);
    expect(screen.shows(ctxWith({ chosenView: 'plan' }).ctx)).toBe(false);
    expect(screen.shows(ctxWith({ ready: undefined }).ctx)).toBe(false);
    expect(takeoffOpen(ctxWith().ctx)).toBe(true);
    expect(takeoffOpen(ctxWith({ shownView: 'plan' }).ctx)).toBe(false);
  });

  it('draws its panel, table and inspector in the screen places, and gives the Plan left panel no Takeoff tab', () => {
    expect(feature.screenCanvas!(ctxWith().ctx)).not.toBeNull();
    expect(feature.screenLeftPanel!(ctxWith().ctx)).not.toBeNull();
    expect(feature.screenInspector!(ctxWith().ctx)).not.toBeNull();
    expect(feature.screenCanvas!(ctxWith({ ready: undefined }).ctx)).toBeNull();
    expect(feature.screenInspector!(ctxWith({ chosenView: 'plan', shownView: 'plan' }).ctx)).toBeNull();
    // No left panel tab and no part over the plan.
    expect(feature.leftPanelProps).toBeUndefined();
    expect(feature.canvasItems).toBeUndefined();
    expect(feature.inspectorOver).toBeUndefined();
  });

  it('keeps the standard rail with Select, Check and Help while it shows', () => {
    expect(feature.screen!.standardRail!(ctxWith().ctx)).toBe(true);
    expect(feature.railProps!(ctxWith().ctx)).toEqual({ screen: TAKEOFF_RAIL });
    expect(TAKEOFF_RAIL.tools).toEqual(['select', 'check', 'help']);
    expect(feature.railProps!(ctxWith({ chosenView: 'plan' }).ctx)).toEqual({});
  });

  it('the Export menu opener chooses the Takeoff tab, as a press of it', () => {
    const { ctx, set, notify } = ctxWith({ chosenView: 'plan', shownView: 'plan' });
    openTakeoff(ctx);
    expect(notify).toHaveBeenCalledWith('takeoff');
    expect(set).toHaveBeenCalledWith('takeoff');
  });
});
