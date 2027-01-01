// EZD-3043 (2.5D build spec "Generated views > Elevations"; AC-EZD-3043-2, -4): the Elevation feature shows its screen
// while Elevation is the chosen view and the editor is ready, covering the plan; EZD-3068: its header tab is listed second once the plan canvas is up;
// `openElevation` opens it on one face; and its screen code is reached only by import() of the lazy part.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createFeaturePage } from '../shared/feature-page';
import { editorViews, knownView } from '../shared/feature-slots';
import { feature, openElevation } from './elevation';
import { features } from './index.generated';
import type { EditorFeatureContext, FeatureReady } from './types';

const ctxWith = (over: Partial<EditorFeatureContext> = {}) =>
  ({
    projectId: 'p',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    ready: {} as FeatureReady,
    page: createFeaturePage(),
    chosenView: 'elevation',
    ...over,
  }) as unknown as EditorFeatureContext;

describe('EZD-3043 Elevation feature', () => {
  it('shows its screen, covering the plan, only while Elevation is chosen and the editor is ready', () => {
    const screen = feature.screen!;
    expect(screen.view).toBe('elevation');
    expect(screen.hidesPlan).toBe(true);
    expect(screen.shows(ctxWith())).toBe(true);
    expect(screen.shows(ctxWith({ chosenView: 'plan' }))).toBe(false);
    expect(screen.shows(ctxWith({ chosenView: '3d' }))).toBe(false);
    expect(screen.shows(ctxWith({ ready: undefined }))).toBe(false);
    expect(feature.active(ctxWith())).toBe(true);
    expect(feature.screenCanvas!(ctxWith())).not.toBeNull();
    expect(feature.screenLeftPanel!(ctxWith())).not.toBeNull();
    expect(feature.screenCanvas!(ctxWith({ ready: undefined }))).toBeNull();
  });

  it('is listed, may be chosen, and (EZD-3068) lists its header tab after Plan once the plan canvas is up', () => {
    expect(features).toContain(feature);
    expect(knownView(features, 'elevation')).toBe(true);
    expect(editorViews(features, ctxWith({ planUp: true })).slice(0, 2)).toEqual(['plan', 'elevation']);
    expect(editorViews(features, ctxWith({ planUp: false }))).not.toContain('elevation');
  });

  it('?view=elevation starts the page on Elevation', () => {
    expect(createFeaturePage('elevation').view.get()).toBe('elevation');
  });

  it('openElevation holds the face and chooses Elevation, telling the page of the press', () => {
    const page = createFeaturePage();
    const pressed = vi.fn();
    page.viewPressed.add(pressed);
    openElevation({ page }, 'W-1', 'right');
    expect(page.elevationFace.get()).toEqual({ wallId: 'W-1', side: 'right' });
    expect(page.view.get()).toBe('elevation');
    expect(pressed).toHaveBeenCalledWith('elevation');
    expect(() => openElevation({ page: undefined }, 'W-1', 'left')).not.toThrow();
  });

  it('AC-4: the feature file reaches the screen only by import() (no static import of the lazy part or the geometry)', () => {
    const src = readFileSync(new URL('./elevation.tsx', import.meta.url), 'utf8');
    const statics = [...src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm)].map(
      (m) => m[1],
    );
    expect(statics.some((s) => s!.includes('lazy/elevation-view'))).toBe(false);
    expect(statics.some((s) => s!.startsWith('@ezdraft/geometry'))).toBe(false);
    expect(src).toContain("import('../../lazy/elevation-view')");
  });
});
