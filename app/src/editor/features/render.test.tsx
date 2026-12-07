// EZD-1106 (S08 Entry points "Render tab in the header"; S08 Layout "Tool rail: standard rail plus the code Check
// button", "Left panel: 'Angle · Pick the camera first' ..."; vault/build/assumptions/EZD-1106.md Settled "Render tab
// rail"): the Render feature lists its tab once the plan canvas is up, shows when its tab is chosen, keeps the
// standard rail once the setup module's rail use is in, and its screen gives the left panel and status bar their parts.
import { describe, expect, it } from 'vitest';
import { createValueStore } from '../shared/value-store';
import { createFeaturePage } from '../shared/feature-page';
import {
  editorScreen,
  editorViews,
  leftPanelSlot,
  standardRailShows,
} from '../shared/feature-slots';
import type { RailScreen } from '../tools/DrawingRail';
import { feature } from './render';
import type { EditorFeatureContext } from './types';

const RAIL: RailScreen = { tools: ['select'], activeId: 'select', onSelect: () => true };

function ctxOn(
  view: 'plan' | 'render',
  o: { rail?: RailScreen; planUp?: boolean } = {},
): EditorFeatureContext {
  const setup = createValueStore({ angle: null, step: 'angle', orbit: false });
  return {
    projectId: 'p1',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page: createFeaturePage(view),
    planUp: o.planUp ?? true,
    chosenView: view,
    shownView: view,
    own: new Map([['render', { setup, ...(o.rail ? { rail: o.rail } : {}) }]]),
  };
}

describe('EZD-1106 the Render feature', () => {
  it('lists the Render tab only with the plan canvas up, and shows only when Render is chosen', () => {
    expect(editorViews([feature], ctxOn('plan'))).toEqual(['plan', 'render']);
    expect(editorViews([feature], ctxOn('plan', { planUp: false }))).toEqual(['plan']);
    expect(feature.screen?.shows(ctxOn('render'))).toBe(true);
    expect(feature.screen?.shows(ctxOn('plan'))).toBe(false);
    expect(feature.screen?.hidesPlan).toBeUndefined();
  });

  it('keeps the standard rail once the rail use is in, and hands it over only while Render shows', () => {
    expect(standardRailShows([feature], ctxOn('render', { rail: RAIL }))).toBe(true);
    expect(standardRailShows([feature], ctxOn('render'))).toBe(false);
    expect(feature.railProps?.(ctxOn('render', { rail: RAIL })).screen).toBe(RAIL);
    expect(feature.railProps?.(ctxOn('plan', { rail: RAIL })).screen).toBeUndefined();
  });

  it("on Render the left panel is the screen's own (the angle panel)", () => {
    const ctx = ctxOn('render');
    const screen = editorScreen(ctx);
    expect(screen).toEqual({ show3d: false, showSheets: false, showPlan: true, showScreen: true });
    const panel = leftPanelSlot(screen, [feature], ctx, {
      sheets: () => 'render-panel',
      layers: () => 'layers',
    });
    expect(panel).toBe('render-panel');
  });
});
