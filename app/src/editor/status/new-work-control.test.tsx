// EZD-3037b (AC-EZD-3037b-1; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan": walls
// coloured by phase, all drawn together; audit reversal 5 "the plan has an Existing/Proposed switch ... all phases
// shown together by color"; ticket text "Keep, for now, the status a new object takes ... shown in the status bar as
// the control for what new work is drawn as"). Expected values from the ticket, the spec and the wording recorded in
// vault/build/assumptions/EZD-3037a.md (label "New work", group "What new work is drawn as", buttons Existing and New),
// never from the code. Rendered in the real office catalog, English; the real phase, layer and drawing stores.
import { DEFAULT_SNAP_SETTINGS, type ObjectStatus } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { objectShownBy } from '../../lib/plan/phase-view';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements } from '../../../test-harness/projects-markup';
import { createLayerSetting } from '../layers/layer-setting';
import { LeftPanel, roomFieldsModule } from '../layers/LeftPanel';
import { createModelLayerState } from '../layers/model-layer-state';
import { createModelStore } from '../model/model-store';
import { baseObjects } from '../tools/test-utils/fixtures';
import { PlanStatusStart } from './PlanStatus';
import { createPhaseSetting, type PhaseSetting } from './phase-setting';
import { createOriginalLayoutSetting } from './original-layout-setting';
import { ConfirmProvider } from '../../components/states/ConfirmProvider';
import type { ScaleSetting, SnapSettingsStore } from './view-settings';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const scaleStub: ScaleSetting = {
  get: () => 0.5,
  set: vi.fn(),
  subscribe: () => () => {},
  failed: () => false,
  retry: vi.fn(),
  dispose: vi.fn(),
};

const snapStub: SnapSettingsStore = {
  get: () => DEFAULT_SNAP_SETTINGS,
  setToggle: vi.fn(),
  setIncrement: vi.fn(),
  subscribe: () => () => {},
  held: () => false,
  setHeld: vi.fn(),
  effective: () => DEFAULT_SNAP_SETTINGS,
};

const phaseOf = (view: 'existing' | 'proposed') =>
  createPhaseSetting({ view, canEdit: false, save: async () => true });

function layersOver(phase: PhaseSetting) {
  const store = createModelStore({ objects: baseObjects() });
  const layers = createLayerSetting(phase);
  layers.attachModelLayers(createModelLayerState(), () => store.getState().objects);
  return { store, layers };
}

const STATUSES: readonly ObjectStatus[] = ['existing', 'new', 'demo'];

describe('EZD-3037b no view switch, no Phase eyes; the new-work control stays', () => {
  beforeAll(async () => {
    await roomFieldsModule.load();
  });

  // EZD-3038b: the Original layout step replaces the new-work control (original-layout-control.test.tsx covers it).
  it('the status bar has no View or phase control; the Original layout step is in its place', () => {
    const originalLayout = createOriginalLayoutSetting({
      layout: { versionId: null, reopened: false },
      canEdit: true,
      post: vi.fn(),
    });
    const html = render(
      <ConfirmProvider>
        <PlanStatusStart scale={scaleStub} snap={snapStub} originalLayout={originalLayout} />
      </ConfirmProvider>,
    );
    expect(elements(html, 'status-phase')).toHaveLength(0);
    expect(elements(html, 'status-original-layout')).toHaveLength(1);
    expect(html).not.toContain('Proposed');
    expect(html).not.toContain('Phase view');
    expect(html).not.toMatch(/>View</);
  });

  it('pressing either button changes nothing drawn: every status stays shown', () => {
    const phase = phaseOf('existing');
    const { layers } = layersOver(phase);
    const shownAll = () => STATUSES.map((s) => objectShownBy(layers, 'wall', s));
    expect(shownAll()).toEqual([true, true, true]);
    for (const view of ['proposed', 'existing', 'proposed'] as const) {
      phase.setView(view);
      expect(phase.get().view).toBe(view);
      expect(shownAll(), view).toEqual([true, true, true]);
    }
  });

  it('the left panel has no Phase eyes', () => {
    const phase = phaseOf('existing');
    const { store, layers } = layersOver(phase);
    const html = render(
      <LeftPanel
        store={store}
        layers={layers}
        selection={{ getUi: () => ({ ids: [], selectMore: false }), subscribe: () => () => {}, select: () => {} }}
        showObject={() => true}
        canEdit
      />,
    );
    for (const status of STATUSES) {
      expect(elements(html, `layer-eye-${status}`), status).toHaveLength(0);
      for (const row of elements(html, `layer-row-${status}`)) {
        // The row's one button is its lock (kept); no eye button and no eye icon.
        const buttons = [...row.inner.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
        expect(buttons, status).toHaveLength(1);
        expect(attr(buttons[0]!, 'data-testid'), status).toBe(`layer-lock-${status}`);
        expect(row.inner, status).not.toContain('visibility');
      }
    }
  });
});
