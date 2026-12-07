// EZD-1010 (S07 Controls "Option card A / B / C ... Card shows label, name, spec, mini diagram, 'Internal · not shown to
// client' and cost (Base or +$ delta). Selected state. Cost hidden without See company costs.", "Duplicate option ...
// Disabled when three options exist", "Info note"; S07 Permissions "Without it, the cost value is hidden; the 'Internal'
// label stays."; AC-EZD-1010-2; vault/build/assumptions/EZD-1010.md Settled rows): the Design options inspector, rendered
// in the real office catalog, English. The cost lines come from a stub of the cost-lines route's answer.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import type { CostState, OptionCosts } from './option-costs';
import { createOptionView, duplicateCurrent } from './option-view';
import { Options3d } from './Options3d';

const GROUP = '70000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const opt = (label: 'A' | 'B' | 'C', name: string): ObjectValue => ({
  type: 'design_option',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { groupId: GROUP, groupName: 'Family room · faux beams', label, name, status: 'draft', modelDelta: [] },
});

const costsOf = (state: CostState): OptionCosts => ({
  get: () => state,
  subscribe: () => () => {},
  load: async () => {},
  save: async () => true,
  copy: async () => true,
});

// Settled worked example: B has 3 × $412.50 and 12.5 × $8.10 ($1,338.75); A has none.
const SHOWN: CostState = {
  kind: 'shown',
  lines: [
    { id: 'l1', optionId: B, item: '6x8 box beam', qty: 3, unitCost: 412.5, sort: 0 },
    { id: 'l2', optionId: B, item: 'Stain', qty: 12.5, unitCost: 8.1, sort: 1 },
  ],
};

function setup(objects: [string, ObjectValue][]) {
  const store = createModelStore({ objects: new Map(objects) });
  const view = createOptionView(store);
  return { store, view };
}

describe('EZD-1010 Design options inspector', () => {
  it('cards show label and name, "Internal · not shown to client", and with See company costs A "Base", B "+$1,338.75"', () => {
    const { store, view } = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')]]);
    const html = render(
      <Options3d view={view} routed={store} costs={costsOf(SHOWN)} canEditModel mayEdit />,
    );
    expect(html).toContain(en['office.scene3d_layers.options.title']);
    expect(html).toContain('Family room · faux beams');
    expect(html).toContain('Ridge only');
    expect(html).toContain('Three beams');
    expect(html).toContain(en['office.scene3d_layers.options.status.draft']);
    expect(html).toContain('data-testid="scene-3d-option-internal-A"');
    expect(html).toContain('data-testid="scene-3d-option-internal-B"');
    expect(html.split(en['office.scene3d_layers.options.internal']).length - 1).toBe(2);
    expect(html).toMatch(/data-testid="scene-3d-option-cost-A"[^>]*>Base</);
    expect(html).toMatch(/data-testid="scene-3d-option-cost-B"[^>]*>\+\$1,338\.75</);
    expect(html).toContain(en['office.scene3d_layers.options.note']);
    // A is selected first (the working copy).
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="scene-3d-option-select-A"/);
    view.dispose();
  });

  it('AC-EZD-1010-2: without See company costs (the route answered 403) no cost value shows; "Internal" stays', () => {
    const { store, view } = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')]]);
    const html = render(
      <Options3d view={view} routed={store} costs={costsOf({ kind: 'hidden' })} canEditModel mayEdit />,
    );
    expect(html).not.toContain('scene-3d-option-cost-');
    expect(html).not.toContain('$');
    expect(html).not.toContain(en['office.scene3d_layers.options.base']);
    expect(html).toContain('data-testid="scene-3d-option-internal-A"');
    expect(html).toContain('data-testid="scene-3d-option-internal-B"');
    view.dispose();
  });

  it('selecting B marks B selected', () => {
    const { store, view } = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')]]);
    view.select(B);
    const html = render(<Options3d view={view} routed={store} costs={costsOf(SHOWN)} canEditModel mayEdit />);
    expect(html).toMatch(/data-selected="true" data-testid="scene-3d-option-B"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="scene-3d-option-select-B"/);
    view.dispose();
  });

  it('Duplicate option: shown with Edit model, disabled at three options or without the lock, hidden without Edit model', () => {
    const two = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')]]);
    const enabled = render(<Options3d view={two.view} routed={two.store} costs={costsOf(SHOWN)} canEditModel mayEdit />);
    expect(enabled).toMatch(/<button[^>]*data-testid="scene-3d-option-duplicate"/);
    expect(enabled).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-duplicate"/);
    const locked = render(
      <Options3d view={two.view} routed={two.store} costs={costsOf(SHOWN)} canEditModel mayEdit={false} />,
    );
    expect(locked).toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-duplicate"/);
    const viewer = render(
      <Options3d view={two.view} routed={two.store} costs={costsOf(SHOWN)} canEditModel={false} mayEdit={false} />,
    );
    expect(viewer).not.toContain('scene-3d-option-duplicate');
    two.view.dispose();

    const three = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')], [C, opt('C', 'Coffered')]]);
    const full = render(<Options3d view={three.view} routed={three.store} costs={costsOf(SHOWN)} canEditModel mayEdit />);
    expect(full).toMatch(/<button[^>]*disabled=""[^>]*data-testid="scene-3d-option-duplicate"/);
    three.view.dispose();
  });

  it('Duplicate option adds the copy into the lowest unused letter as one undo step, selects it and copies its cost lines', () => {
    const { store, view } = setup([[A, opt('A', 'Ridge only')], [B, opt('B', 'Three beams')]]);
    const copied: [string, string][] = [];
    const costs = { copy: async (f: string, t: string) => (copied.push([f, t]), true) };
    const NEW = '80000000-0000-4000-8000-0000000000cc';
    view.select(B);
    expect(duplicateCurrent(view, store, costs, NEW)).toBe(NEW);
    expect(store.getState().past).toHaveLength(1);
    expect(view.getChoice().option?.data).toMatchObject({ label: 'C', name: 'Three beams' });
    expect(copied).toEqual([[B, NEW]]);
    // At three, nothing is added.
    expect(duplicateCurrent(view, store, costs, A.replace('a', 'd'))).toBeNull();
    store.undo();
    expect(view.getChoice().group?.options.map((o) => o.data.label)).toEqual(['A', 'B']);
    view.dispose();
  });
});
