// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | ... | Requires Edit model and edit lock."; vault/build/
// assumptions/EZD-1602.md Settled "Status of the placed object; permission"): the editor gives the drawer a place
// target only while the member may edit (Edit model, the lock, the working copy) and the plan's floor view shows.
import { describe, expect, it, vi } from 'vitest';
import type { PlanSurface } from '../ceiling/surface';
import { catalogDropTarget } from './drop-target-of';
import type { EditorFeatureContext, FeatureReady } from '../features/types';
import { createFeaturePage } from '../shared/feature-page';

const page = createFeaturePage();
const newObjectStatus = vi.fn(() => 'existing' as const);
const ready = {
  controllers: {
    // EZD-3038b: a placed item's status comes from the Original layout step, no longer the phase View.
    originalLayout: { newObjectStatus },
    plan: { handle: { screenToModel: (p: unknown) => p, getPixelsPerInch: () => 3 } },
  },
  onMessage: () => {},
} as unknown as FeatureReady;

const ctx = (o: {
  view?: 'plan' | '3d' | 'sheets' | 'render';
  surface?: PlanSurface;
  mayEdit?: boolean;
  ready?: boolean;
}): EditorFeatureContext => {
  page.surface.setSurface(o.surface ?? 'floor');
  return {
    projectId: 'p1',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: o.mayEdit ?? true,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: o.ready === false ? undefined : ready,
    shownView: o.view ?? 'plan',
  };
};

describe('EZD-1602 where cards drop', () => {
  it('on the Plan tab floor view, for a member who may edit; the new status is the Original layout step\'s', () => {
    const t = catalogDropTarget(ctx({}));
    expect(t).not.toBeNull();
    expect(t!.newStatus()).toBe('existing');
    expect(t!.handle.getPixelsPerInch()).toBe(3);
  });

  it('not view only or without the lock, not on 3D, Render, Sheets or the Ceiling and Both views, not before ready', () => {
    expect(catalogDropTarget(ctx({ mayEdit: false }))).toBeNull();
    for (const view of ['3d', 'render', 'sheets'] as const)
      expect(catalogDropTarget(ctx({ view }))).toBeNull();
    for (const surface of ['ceiling', 'both'] as const)
      expect(catalogDropTarget(ctx({ surface }))).toBeNull();
    expect(catalogDropTarget(ctx({ ready: false }))).toBeNull();
  });
});
