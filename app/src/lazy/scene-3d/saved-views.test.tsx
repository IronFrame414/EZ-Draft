// EZD-1006 (S07 Layout "Left panel: Saved views (count, thumbnail list)"; "Saved view row" "Row shows thumbnail, name,
// mode (orbit/walk/ortho, angle or eye height)" "Selected state"; Permissions "Edit model"; board S07ThreeD "Saved
// views", "Save view", "orbit · 60°", "walk · eye 5'-6""; Q-0214 "No permission: controls are hidden"): the list and
// the Save view button as drawn (static markup: the unit project has no DOM; the clicks are in e2e/saved-views.spec.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConfirmProvider } from '../../components/states/ConfirmProvider';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { SavedView, SavedViews, SavedViewsState } from './saved-views';
import { SavedViewsList, SaveViewButton } from './SavedViews';
import { Scene3dOverlay } from './Scene3dOverlay';
import { createScene3d } from './scene';
import { createModelStore } from '../../editor/model/model-store';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <ConfirmProvider>{node}</ConfirmProvider>
    </MessagesProvider>,
  );

const view = (id: string, name: string, more: Partial<SavedView>): SavedView => ({
  id,
  name,
  mode: 'orbit',
  position: [0, 0, 0],
  target: [1, 1, 1],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
  thumbUrl: null,
  ...more,
});

function stub(state: SavedViewsState): SavedViews {
  const no = async () => false;
  return {
    state: () => state,
    load: async () => {},
    save: no,
    rename: no,
    overwrite: no,
    remove: no,
    go: () => {},
    subscribe: () => () => {},
    dispose: () => {},
  };
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const ROWS = [
  view(A, 'Family room, overview', { fov: 60, thumbUrl: 'https://thumb/a.webp' }),
  view(B, 'Vault, look up', { mode: 'walk', eyeHeight: 66 }),
  view(C, 'Kitchen wall, straight', { mode: 'ortho', halfHeight: 70 }),
];

describe('EZD-1006 Saved views list', () => {
  it('draws the title, the count and each row: thumbnail, name and mode line; the selected row is pressed', () => {
    const out = html(
      <SavedViewsList views={stub({ status: 'ready', views: ROWS, selected: A })} canEdit />,
    );
    expect(out).toContain('Saved views');
    expect(out).toMatch(/data-testid="scene-3d-views-count"[^>]*>3</);
    expect(out).toContain('src="https://thumb/a.webp"');
    expect(out).toContain('Family room, overview');
    expect(out).toContain('orbit · 60°');
    expect(out).toContain(`walk · eye 5&#x27; 6&quot;`);
    expect(out).toMatch(/>ortho</);
    expect(out).toMatch(new RegExp(`data-testid="scene-3d-view-${A}" data-selected="true"`));
    expect(out).toMatch(new RegExp(`aria-pressed="true" data-testid="scene-3d-view-go-${A}"`));
    expect(out).toContain(`data-testid="scene-3d-view-menu-${A}"`);
  });

  it('without Edit model the rows still show and the row menu is hidden', () => {
    const out = html(
      <SavedViewsList
        views={stub({ status: 'ready', views: ROWS, selected: null })}
        canEdit={false}
      />,
    );
    expect(out).toContain(`data-testid="scene-3d-view-go-${A}"`);
    expect(out).not.toContain('scene-3d-view-menu-');
  });

  it('empty: one short line; failed: the message with Retry (Q-0214)', () => {
    const empty = html(
      <SavedViewsList views={stub({ status: 'ready', views: [], selected: null })} canEdit />,
    );
    expect(empty).toContain('No saved views yet');
    const failed = html(
      <SavedViewsList views={stub({ status: 'failed', views: [], selected: null })} canEdit />,
    );
    expect(failed).toContain('Couldn&#x27;t load saved views.');
    expect(failed).toContain('Retry');
  });

  it('Save view is in the toolbar with Edit model and hidden without it', () => {
    const views = stub({ status: 'ready', views: [], selected: null });
    expect(html(<SaveViewButton views={views} />)).toContain('Save view');
    const scene = createScene3d({ store: createModelStore({ objects: new Map() }) });
    try {
      expect(html(<Scene3dOverlay scene={scene} views={views} canEdit />)).toContain(
        'data-testid="scene-3d-save-view"',
      );
      expect(html(<Scene3dOverlay scene={scene} views={views} canEdit={false} />)).not.toContain(
        'scene-3d-save-view',
      );
    } finally {
      scene.dispose();
    }
  });
});
