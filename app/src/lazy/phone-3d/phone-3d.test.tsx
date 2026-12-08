// EZD-1013 (AC-EZD-1013-1 "Phone shows saved views in the bottom sheet"; S07 Layout "Phone: full-screen viewport with
// view cube, Measure button and saved views in a bottom sheet; no inspector"; board S17c touch hints "Orbit", "2
// fingers pan", "Pinch"; vault/build/assumptions/EZD-1013.md Settled rows): the phone viewer and its sheet as drawn
// (static markup: the unit project has no DOM; taps are in e2e/phone-3d.spec.ts).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EditorPhoneNotice } from '../../components/phone/EditorPhoneNotice';
import { ConfirmProvider } from '../../components/states/ConfirmProvider';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { es } from '../../server/messages/catalogs/es';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import type { SavedView, SavedViews } from '../scene-3d';

type SavedViewsState = ReturnType<SavedViews['state']>;
import { PhoneViewer3d, ViewsSheet, type Scene3dModule } from './PhoneViewer3d';

const here = path.dirname(fileURLToPath(import.meta.url));

const messages = { ...catalogFor('office', 'en'), ...catalogFor('field', 'en') };
const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages as never}>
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
  fov: 60,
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
const ROWS = [
  view(A, 'Kitchen, from the door', { thumbUrl: 'https://thumb/a.webp' }),
  view(B, 'Island, eye level', { mode: 'walk', eyeHeight: 66 }),
];

async function listModule(): Promise<Pick<Scene3dModule, 'SavedViewsList'>> {
  const { SavedViewsList } = await import('../scene-3d/SavedViews');
  return { SavedViewsList };
}

describe('EZD-1013 phone saved views sheet', () => {
  it('AC-EZD-1013-1 closed: the sheet handle reads "Saved views" and the list is not drawn', async () => {
    const out = html(<ViewsSheet mod={await listModule()} views={stub({ status: 'ready', views: ROWS, selected: null })} />);
    expect(out).toContain('data-testid="phone-3d-sheet-handle"');
    expect(out).toMatch(/aria-expanded="false"/);
    expect(out).toContain('Saved views');
    expect(out).not.toContain('Kitchen, from the door');
  });

  it('AC-EZD-1013-1 open: each saved view is a row with its thumbnail, name and mode, with no rename or delete', async () => {
    const out = html(
      <ViewsSheet
        mod={await listModule()}
        views={stub({ status: 'ready', views: ROWS, selected: null })}
        defaultOpen
      />,
    );
    expect(out).toMatch(/aria-expanded="true"/);
    expect(out).toContain('src="https://thumb/a.webp"');
    expect(out).toContain('Kitchen, from the door');
    expect(out).toContain('orbit · 60°');
    expect(out).toContain('Island, eye level');
    expect(out).toContain(`walk · eye 5&#x27; 6&quot;`);
    expect(out).toContain(`data-testid="scene-3d-view-go-${A}"`);
    expect(out).toContain(`data-testid="scene-3d-view-go-${B}"`);
    // Settled "no rename or delete on phone": no row menu.
    expect(out).not.toContain('scene-3d-view-menu-');
    expect(out).not.toContain('Rename');
    expect(out).not.toContain('Delete');
    // No Save view on the phone (read only).
    expect(out).not.toContain('scene-3d-save-view');
  });

  it('open with no saved views: "No saved views yet"', async () => {
    const out = html(
      <ViewsSheet mod={await listModule()} views={stub({ status: 'ready', views: [], selected: null })} defaultOpen />,
    );
    expect(out).toContain('No saved views yet');
  });
});

describe('EZD-1013 phone viewer frame', () => {
  const controllers = {} as Parameters<Scene3dModule['createScene3d']>[0];
  const never = { load: () => new Promise<Scene3dModule>(() => {}), preload: () => {}, peek: () => undefined };

  it('full screen with the way back and the project name; the viewport waits for the 3D module', () => {
    const out = html(
      <PhoneViewer3d
        controllers={controllers}
        projectId={A}
        title="Kitchen remodel"
        onClose={() => {}}
        module={never}
      />,
    );
    expect(out).toContain('data-testid="phone-3d"');
    expect(out).toContain('aria-label="3D view"');
    expect(out).toContain('aria-label="Back to project"');
    expect(out).toContain('Kitchen remodel');
    expect(out).toContain('data-testid="phone-3d-loading"');
    // S07 D8: no inspector.
    expect(out).not.toContain('inspector');
  });
});

describe('EZD-1013 phone notice and View in 3D', () => {
  const field = catalogFor('field', 'en');
  const notice = (node: React.ReactElement) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={field as never}>
        {node}
      </MessagesProvider>,
    );

  it('with the session open, the notice keeps its text and adds the View in 3D button', () => {
    const out = notice(<EditorPhoneNotice onView3d={() => {}} />);
    expect(out).toContain('data-phone-notice');
    expect(out).toContain('data-testid="phone-view-3d"');
    expect(out).toContain('>View in 3D<');
  });

  it('without a session (or on /dev/device) there is no button', () => {
    const out = notice(<EditorPhoneNotice title="P" />);
    expect(out).toContain('data-phone-notice');
    expect(out).not.toContain('phone-view-3d');
  });
});

describe('EZD-1013 messages and loading', () => {
  it('the viewer words are in English and Spanish, and the phone-3d slice holds them', () => {
    const E = en as unknown as Record<string, string>;
    const S = es as unknown as Record<string, string>;
    expect(E['field.device.view_3d']).toBe('View in 3D');
    expect(E['field.phone3d.hint_orbit']).toBe('Orbit');
    expect(E['field.phone3d.hint_pan']).toBe('2 fingers pan');
    expect(E['field.phone3d.hint_pinch']).toBe('Pinch');
    expect(E['field.phone3d.saved_views']).toBe('Saved views');
    for (const k of Object.keys(E).filter((k) => k.startsWith('field.phone3d.') || k === 'field.device.view_3d')) {
      expect(S[k], k).toBeTruthy();
    }
    expect(SCREEN_MESSAGES['phone-3d']).toContain('field.phone3d.');
  });

  it('three reaches the phone viewer only through lazy modules: phone-3d loads scene-3d by import()', () => {
    const src = readFileSync(path.join(here, 'PhoneViewer3d.tsx'), 'utf8');
    expect(src).toMatch(/import\('\.\.\/scene-3d'\)/);
    expect(src).not.toMatch(/from '\.\.\/scene-3d\/(?!index)/);
    const notices = readFileSync(path.join(here, '../../editor/shared/editor-notices.tsx'), 'utf8');
    expect(notices).toMatch(/import\('\.\.\/\.\.\/lazy\/phone-3d'\)/);
  });
});
