// EZD-3037b (AC-EZD-3037b-1; spec additions 2026-12-19-model-2-5d-build-spec.md "Generated views > Working plan": walls
// coloured by phase, all drawn together; audit reversal 5 "the plan has an Existing/Proposed switch ... all phases
// shown together by color"; ticket text "Keep, for now, the status a new object takes ... shown in the status bar as
// the control for what new work is drawn as"). Expected values from the ticket, the spec and the wording recorded in
// vault/build/assumptions/EZD-3037a.md (label "New work", group "What new work is drawn as", buttons Existing and New),
// never from the code. Rendered in the real office catalog, English; the real phase, layer and drawing stores.
import { DEFAULT_SNAP_SETTINGS, type ObjectStatus, type Point } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { objectShownBy, type PhaseSource } from '../../lib/plan/phase-view';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { createLayerSetting } from '../layers/layer-setting';
import { LeftPanel, roomFieldsModule } from '../layers/LeftPanel';
import { createModelLayerState } from '../layers/model-layer-state';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createDrawingController, type DrawingHandle } from '../tools/drawing-controller';
import { baseObjects, idSeq, wallsOf, WHEN, WHO } from '../tools/test-utils/fixtures';
import { PlanStatusStart } from './PlanStatus';
import { createPhaseSetting, type PhaseSetting } from './phase-setting';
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

  it('the status bar has one phase control, for what new work is drawn as: Existing and New, no View or Proposed', () => {
    const html = render(<PlanStatusStart scale={scaleStub} snap={snapStub} phase={phaseOf('existing')} />);
    const groups = elements(html, 'status-phase');
    expect(groups).toHaveLength(1);
    expect(attr(groups[0]!.attrs, 'aria-label')).toBe('What new work is drawn as');
    const buttons = [...groups[0]!.inner.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) =>
      textOf(m[1]!),
    );
    expect(buttons).toEqual(['Existing', 'New']);
    expect(html).toContain('New work');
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

  it('the new-work control sets the next drawn wall: Existing, then New, then Existing again', () => {
    const phase = phaseOf('existing');
    const { store, layers } = layersOver(phase);
    const PPI = 8 / 3;
    const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
    let receiver: PlanPointerReceiver | null = null;
    const handle: DrawingHandle = {
      getCursor: () => null,
      getPixelsPerInch: () => PPI,
      modelToScreen: toScreen,
      onCameraChange: () => () => {},
      setPointerReceiver: (r) => void (receiver = r),
      setHoverMode: () => {},
      getHoveredWallId: () => null,
      wallAt: () => null,
    };
    // As create-controllers.ts wires the drawing tools: the layer filter, and the status the new-work control sets.
    const source: PhaseSource = {
      version: () => layers.version(),
      shown: (s) => layers.shown(s),
      shownObject: (type, s, kind, id) => objectShownBy(layers, type, s, kind, id),
      subscribe: (l) => layers.subscribe(l),
      newObjectStatus: () => phase.newObjectStatus(),
    };
    const controller = createDrawingController({
      handle,
      store,
      viewer: { appUserId: WHO, canEdit: true },
      onMessage: () => {},
      newId: idSeq(100),
      now: () => WHEN,
      phase: source,
    });
    const ev = (kind: PlanPointerEvent['kind'], x: number, y: number): PlanPointerEvent => ({
      kind,
      model: { x, y },
      screen: toScreen({ x, y }),
      pointerType: 'mouse',
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    });
    const click = (x: number, y: number) => {
      receiver!(ev('down', x, y));
      receiver!(ev('up', x, y));
    };
    const esc = { key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, target: null };
    const drawAt = (y: number) => {
      controller.selectTool('wall');
      click(0, y);
      click(120, y);
      controller.keyDown(esc);
      controller.keyDown(esc);
    };

    drawAt(0);
    phase.setView('proposed');
    drawAt(60);
    phase.setView('existing');
    drawAt(120);
    const statuses = wallsOf(store.getState().objects)
      .sort((a, b) => a.data.geometry.start.y - b.data.geometry.start.y)
      .map((w) => w.data.status);
    expect(statuses).toEqual(['existing', 'new', 'existing']);
    controller.dispose();
  });
});
