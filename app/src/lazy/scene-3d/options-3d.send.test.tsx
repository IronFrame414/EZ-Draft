// EZD-1206 (S07 Controls "Send options to client | Inspector, primary", "Copy link (not in mockup) | Inspector, next to
// Send options to client", "Option status pill"; S07 Permissions "Send to client. No edit lock needed."; vault/build/
// assumptions/EZD-1206.md Settled "Copy link beside Send options to client", "Renders not required; offline; view-only",
// "AC added" AC-EZD-1206-4): the Design options inspector's send actions, rendered in the real office catalog, English.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { optionSendLink, optionStatuses } from '../../lib/sends/composer';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import type { OptionCosts } from './option-costs';
import { createOptionView } from './option-view';
import { Options3d } from './Options3d';

const GROUP = '70000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const PROJECT = '10000000-0000-4000-8000-000000000001';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const opt = (label: 'A' | 'B', name: string): ObjectValue => ({
  type: 'design_option',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { groupId: GROUP, groupName: 'Ceiling beams', label, name, status: 'draft', modelDelta: [] },
});

const costs: OptionCosts = {
  get: () => ({ kind: 'hidden' }),
  subscribe: () => () => {},
  load: async () => {},
  save: async () => true,
  copy: async () => true,
};

function setup() {
  const store = createModelStore({ objects: new Map([[A, opt('A', 'Box beams')], [B, opt('B', 'Solid beams')]]) });
  return { store, view: createOptionView(store) };
}

const send = {
  projectId: PROJECT,
  open: () => {},
  online: true,
  fetchImpl: (async () => new Response('{}')) as typeof fetch,
};

afterEach(() => {
  optionSendLink.set(null);
  optionStatuses.set([]);
});

describe('EZD-1206 Send options to client in the Design options inspector', () => {
  it('shows Send options to client with Send to client, also to a view-only member without the lock', () => {
    const { store, view } = setup();
    const html = render(
      <Options3d view={view} routed={store} costs={costs} canEditModel={false} mayEdit={false} send={send} />,
    );
    expect(html).toMatch(/<button[^>]*data-testid="scene-3d-option-send"[^>]*>Send options to client</);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-send"/);
    // Copy link stays hidden until a send of this group returned in this session.
    expect(html).not.toContain('scene-3d-option-copy-link');
    expect(html).toContain(`>${en['office.scene3d_layers.options.status.draft']}<`);
    // S07 States "Offline: ... Send options and Render disabled".
    const offline = render(
      <Options3d view={view} routed={store} costs={costs} canEditModel={false} mayEdit={false} send={{ ...send, online: false }} />,
    );
    expect(offline).toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-send"/);
    view.dispose();
  });

  it('AC-EZD-1206-4: without Send to client there is no Send options to client and no Copy link', () => {
    const { store, view } = setup();
    optionSendLink.set({ groupId: GROUP, link: 'https://ezdraft.test/c/abc', copy: () => {} });
    const html = render(<Options3d view={view} routed={store} costs={costs} canEditModel mayEdit />);
    expect(html).not.toContain('scene-3d-option-send');
    expect(html).not.toContain('scene-3d-option-copy-link');
    view.dispose();
  });

  it('Copy link beside it once a send of this group returned, with that send link; not for another group', () => {
    const { store, view } = setup();
    optionSendLink.set({ groupId: GROUP, link: 'https://ezdraft.test/c/abc', copy: () => {} });
    const html = render(
      <Options3d view={view} routed={store} costs={costs} canEditModel={false} mayEdit={false} send={send} />,
    );
    expect(html).toMatch(/data-testid="scene-3d-option-copy-link" data-link="https:\/\/ezdraft.test\/c\/abc">Copy link</);
    optionSendLink.set({ groupId: '70000000-0000-4000-8000-000000000002', link: 'https://ezdraft.test/c/def', copy: () => {} });
    const other = render(
      <Options3d view={view} routed={store} costs={costs} canEditModel={false} mayEdit={false} send={send} />,
    );
    expect(other).not.toContain('scene-3d-option-copy-link');
    view.dispose();
  });
});

// EZD-1214 (S07 Decisions (9), States "Option approved ... read only", Controls "Option status pill | ... Approved,
// Archived"; vault/build/assumptions/EZD-1214.md Settled "After approval"): once a signed approval chose B, the cards
// read B Approved and A Archived, and Duplicate option and Send options to client are disabled for the group.
describe('EZD-1214 Archived and approved options in the Design options inspector', () => {
  it('a group only sent shows no card status and keeps its actions', () => {
    const { store, view } = setup();
    optionStatuses.set([{ groupId: GROUP, versionNo: 1 }]);
    const html = render(<Options3d view={view} routed={store} costs={costs} canEditModel mayEdit send={send} />);
    expect(html).toContain('>Sent · Version 1<');
    expect(html).not.toContain('scene-3d-option-status-');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-send"/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-duplicate"/);
    view.dispose();
  });

  it('AC-EZD-1214-2: after signing, B reads Approved and A Archived; the group is read only', () => {
    const { store, view } = setup();
    optionStatuses.set([
      {
        groupId: GROUP.toUpperCase(),
        versionNo: 1,
        options: [
          { optionId: A, label: 'A', status: 'archived' },
          { optionId: B, label: 'B', status: 'approved' },
        ],
      },
    ]);
    const html = render(<Options3d view={view} routed={store} costs={costs} canEditModel mayEdit send={send} />);
    expect(html).toMatch(/data-testid="scene-3d-option-status-A">Archived</);
    expect(html).toMatch(/data-testid="scene-3d-option-status-B">Approved</);
    // The pill reads the current option's status (A, the first).
    expect(html).toMatch(/data-testid="scene-3d-options-status">Archived</);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-send"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-duplicate"/);
    view.select(B);
    const onB = render(<Options3d view={view} routed={store} costs={costs} canEditModel mayEdit send={send} />);
    expect(onB).toMatch(/data-testid="scene-3d-options-status">Approved</);
    view.dispose();
  });
});
