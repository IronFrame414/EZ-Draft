// EZD-1017 (vault/build/assumptions/EZD-1017.md Settled "Which inspectors show the preview": "Every Plan inspector
// whose selection has 3D geometry: 180 px tall above the primary action, with the Open 3D button"; board S03Plan: the
// preview over the inspector's footer). Markup through renderToStaticMarkup in the real office catalog, English (as
// PinPanel.test.tsx, RunInspector.test.tsx and BoxInspector.test.tsx), with the preview link set to a stub holding a
// drawn still. Expected: the Plan inspector (a wall of fixture ROOM selected) ends with the preview, so it sits above
// the More footer that follows the panel; the cabinet box and run inspectors (board run fixture) show it before their
// Cabinet schedule button.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { boxInspectorView } from '../cabinets/box-inspector';
import { cabinetView, modelObjects } from '../cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, cabId } from '../cabinets/test-utils/board-run';
import { createModelStore } from '../model/model-store';
import { ROOM, uid } from '../tools/test-utils/fixtures';
import { BoxInspectorScreen } from '../../lazy/cabinet-run/BoxInspector';
import { RunInspector } from '../../lazy/cabinet-run/RunInspector';
import { InspectorPanel } from './InspectorPanel';
import { previewLink, type InspectorPreview } from './preview-3d';

const PREVIEW = 'data-testid="inspector-preview-3d"';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const drawn: InspectorPreview = {
  setIds: () => {},
  state: () => ({ image: { width: 2, height: 1, data: new Uint8ClampedArray(8) }, geometry: true }),
  subscribe: () => () => {},
  draws: () => 1,
  focus: () => {},
  dispose: () => {},
};

beforeEach(() => previewLink.set({ preview: drawn, want: () => {}, open: () => {} }));
afterEach(() => previewLink.set(null));

describe('EZD-1017 where the inspector 3D preview sits', () => {
  it('the Plan inspector: the preview is the last part, above the More footer', () => {
    const wall = uid(1);
    const ui = { ids: [wall], selectMore: false };
    const markup = html(
      <InspectorPanel
        store={createModelStore({ objects: ROOM })}
        selection={{ getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} }}
        canEdit
        drawing={null}
      />,
    );
    const at = markup.indexOf(PREVIEW);
    expect(at).toBeGreaterThan(0);
    // Nothing after the preview's box but its own button and closing tags.
    const rest = markup.slice(at);
    expect(rest.match(/data-testid="/g)).toEqual([
      'data-testid="',
      'data-testid="',
      'data-testid="',
    ]);
    expect(rest).toContain('data-testid="inspector-open-3d"');
  });

  it('the cabinet box inspector: the preview comes before Cabinet schedule', () => {
    const objects = modelObjects(boardModel());
    const view = cabinetView(objects, CAB_FLOOR)!;
    const id = cabId(4);
    const markup = html(
      <BoxInspectorScreen
        view={view}
        objects={objects}
        ids={[id]}
        box={boxInspectorView(view, objects, id)}
        catalog={{ kind: 'ready', items: [] }}
        canEdit
        swapOpen={false}
        onSwapOpen={() => {}}
        onChanges={() => []}
      />,
    );
    const at = markup.indexOf(PREVIEW);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(markup.indexOf('data-testid="box-inspector-schedule"'));
    expect(at).toBeGreaterThan(markup.indexOf('data-testid="box-inspector-title"'));
  });

  it('the cabinet run inspector: the preview comes before Cabinet schedule', () => {
    const objects = modelObjects(boardModel());
    const view = cabinetView(objects, CAB_FLOOR)!;
    const markup = html(
      <RunInspector
        view={view}
        objects={objects}
        catalog={{ kind: 'ready', items: [] }}
        canEdit
        canExport={false}
        onChanges={() => []}
      />,
    );
    const at = markup.indexOf(PREVIEW);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(markup.indexOf('data-testid="run-inspector-schedule"'));
  });
});
