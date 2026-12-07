// EZD-1008 (S07 Layout "Tool rail: standard rail plus the code Check button"; vault/build/assumptions/EZD-1008.md
// Settled "Rail on 3D"): the 3D feature keeps the standard rail once the scene's rail use is in, and hands that use to
// the rail only while 3D shows. The use itself is tested in lazy/scene-3d/rail-3d.test.tsx.
import { describe, expect, it } from 'vitest';
import { createFeaturePage } from '../shared/feature-page';
import { standardRailShows } from '../shared/feature-slots';
import type { RailScreen } from '../tools/DrawingRail';
import { feature } from './scene-3d';
import type { EditorFeatureContext } from './types';

const RAIL: RailScreen = { tools: ['select'], activeId: 'select', onSelect: () => true };

function ctxOn(view: 'plan' | '3d', rail?: RailScreen): EditorFeatureContext {
  return {
    projectId: 'p1',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page: createFeaturePage(view),
    planUp: true,
    chosenView: view,
    shownView: view,
    own: new Map([['scene-3d', { scene: {}, ...(rail ? { rail } : {}) }]]),
  };
}

describe('EZD-1008 the 3D feature and the standard rail', () => {
  it('has no rail of its own; on 3D with the scene in, the standard rail shows', () => {
    expect(feature.screenRail).toBeUndefined();
    expect(standardRailShows([feature], ctxOn('3d', RAIL))).toBe(true);
  });

  it('while the scene loads (no rail use yet) there is no rail, as before EZD-1008', () => {
    expect(standardRailShows([feature], ctxOn('3d'))).toBe(false);
  });

  it('on Plan the 3D screen does not show', () => {
    expect(standardRailShows([feature], ctxOn('plan', RAIL))).toBe(false);
  });

  it("gives the rail the scene's use on 3D only", () => {
    expect(feature.railProps?.(ctxOn('3d', RAIL)).screen).toBe(RAIL);
    expect(feature.railProps?.(ctxOn('plan', RAIL)).screen).toBeUndefined();
  });
});
