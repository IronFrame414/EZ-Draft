// EZD-1007 (S07 Controls "Right-click object (not in mockup) | Menu: Edit in plan, Apply finish, Hide.", "Apply finish
// ... Edit model, plus the edit lock."; States "Locked / view-only: ... Apply finish disabled"; Q-0214 "controls are
// hidden, not greyed"; vault/build/assumptions/EZD-1007.md Settled "Right-click menu and lock", "What Apply finish works
// on"): the 3D inspector's Finish section and the object menu, rendered in the real office catalog, English. The pick
// comes from a stub scene that answers one hit.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { FinishPanel3d } from './Finish3d';
import { Object3dMenu } from './Object3dMenu';
import { createPick3d } from './pick-3d';
import type { Picked3d } from './scene';

const WALL = 'a0000000-0000-4000-8000-000000000002';
const ROOM = 'a0000000-0000-4000-8000-000000000003';
const CAB = 'a0000000-0000-4000-8000-000000000001';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const v = (type: string, attributes: Record<string, unknown>): ObjectValue => ({
  type,
  schemaVersion: 7,
  data: { status: 'existing', level: 'f', attributes },
});

function picked(p: Omit<Picked3d, 'point'>, objects: [string, ObjectValue][]) {
  const pick = createPick3d({ scene: { pickObjects: () => [{ ...p, point: new Vector3() }] } });
  pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
  const store = createModelStore({ objects: new Map(objects) });
  return { pick, store };
}

const hidden = { hidden: { hide() {}, showAll() {}, count: () => 0, has: () => false, subscribe: () => () => {} } };

describe('EZD-1007 the 3D Finish section', () => {
  it('with Edit model and the lock: the face, "Pick a finish" on a button; open, the catalog picker', () => {
    const { pick, store } = picked({ id: WALL, type: 'wall', surface: 'right' }, [[WALL, v('wall', {})]]);
    const html = render(<FinishPanel3d pick={pick} store={store} canApply />);
    expect(html).toContain('data-surface="right"');
    expect(html).toContain(en['office.scene3d_layers.finish.title']);
    expect(html).toContain(en['office.scene3d_layers.finish.surface.right']);
    expect(html).toMatch(/<button[^>]*data-testid="scene-3d-finish-tile"/);
    expect(html).toContain(en['office.scene3d_layers.finish.pick']);
    expect(html).not.toContain('scene-3d-finish-remove');
    pick.setFinishOpen(true);
    expect(render(<FinishPanel3d pick={pick} store={store} canApply />)).toContain('aria-busy');
  });

  it('view only: the finish is shown read only, with no picker and no Remove finish (Q-0214)', () => {
    const ITEM = 'c0000000-0000-4000-8000-000000000001';
    const { pick, store } = picked({ id: ROOM, type: 'room', surface: 'floor' }, [
      [ROOM, v('room', { name: 'Kitchen', floorFinishItemId: ITEM })],
    ]);
    pick.setFinishOpen(true);
    const html = render(<FinishPanel3d pick={pick} store={store} canApply={false} />);
    expect(html).toContain('data-surface="floor"');
    expect(html).toContain(en['office.scene3d_layers.finish.surface.floor']);
    expect(html).toMatch(/<div[^>]*data-testid="scene-3d-finish-tile"/);
    expect(html).not.toContain('scene-3d-finish-remove');
    expect(html).not.toContain('aria-busy');
    // With the lock the finish can be taken off.
    expect(render(<FinishPanel3d pick={pick} store={store} canApply />)).toContain(
      en['office.scene3d_layers.finish.remove'],
    );
  });

  it('view only with no finish reads "No finish"', () => {
    const { pick, store } = picked({ id: WALL, type: 'wall', surface: 'left' }, [[WALL, v('wall', {})]]);
    expect(render(<FinishPanel3d pick={pick} store={store} canApply={false} />)).toContain(
      en['office.scene3d_layers.finish.none'],
    );
  });

  it('a beam set: no second tile (its inspector has Beam finish); Apply finish opens the picker alone', () => {
    const BEAM = 'a0000000-0000-4000-8000-000000000004';
    const { pick, store } = picked({ id: BEAM, type: 'beam', surface: null }, [[BEAM, v('beam', {})]]);
    expect(render(<FinishPanel3d pick={pick} store={store} canApply />)).toBe(render(<></>));
    pick.setFinishOpen(true);
    const html = render(<FinishPanel3d pick={pick} store={store} canApply />);
    expect(html).toContain('data-surface="beam"');
    expect(html).toContain('aria-busy');
    expect(html).not.toContain('scene-3d-finish-tile');
    expect(render(<FinishPanel3d pick={pick} store={store} canApply={false} />)).toBe(render(<></>));
  });

  it('a cabinet takes its look from its catalog item: no Finish section', () => {
    const { pick, store } = picked({ id: CAB, type: 'cabinet_box', surface: null }, [[CAB, v('cabinet_box', {})]]);
    expect(render(<FinishPanel3d pick={pick} store={store} canApply />)).toBe(render(<></>));
  });
});

describe('EZD-1007 the 3D object menu', () => {
  const items = (html: string) => [...html.matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const open = (type: string, surface: Picked3d['surface']) => {
    const { pick } = picked({ id: WALL, type, surface }, []);
    pick.openMenu({ x: 0, y: 0 }, { x: 20, y: 30 });
    return pick;
  };

  it('with Edit model and the lock: Edit in plan, Apply finish, Hide', () => {
    const html = render(
      <Object3dMenu pick={open('wall', 'left')} scene={hidden} canApply onEditInPlan={() => {}} />,
    );
    expect(items(html)).toEqual([
      en['office.scene3d_layers.menu.edit_in_plan'],
      en['office.scene3d_layers.menu.apply_finish'],
      en['office.scene3d_layers.menu.hide'],
    ]);
    expect(html).toContain(`aria-label="${en['office.scene3d_layers.menu.label']}"`);
  });

  it('without them, or on a cabinet, Apply finish is hidden', () => {
    for (const html of [
      render(<Object3dMenu pick={open('wall', 'left')} scene={hidden} canApply={false} onEditInPlan={() => {}} />),
      render(<Object3dMenu pick={open('cabinet_box', null)} scene={hidden} canApply onEditInPlan={() => {}} />),
    ])
      expect(items(html)).toEqual([
        en['office.scene3d_layers.menu.edit_in_plan'],
        en['office.scene3d_layers.menu.hide'],
      ]);
  });

  it('closed when nothing is open', () => {
    const { pick } = picked({ id: WALL, type: 'wall', surface: 'left' }, []);
    expect(render(<Object3dMenu pick={pick} scene={hidden} canApply />)).toBe(render(<></>));
  });
});
