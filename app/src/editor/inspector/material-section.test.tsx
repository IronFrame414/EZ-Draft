// EZD-3125 AC-EZD-3125-1..3 (2.5D build spec "Selections and materials": "Every visible surface in the model has a
// material slot, and a client selection fills it"; ticket spec_ref; vault/build/assumptions/EZD-3125.md). The inspector
// markup through renderToStaticMarkup in the real office catalog, English; the picks through the model store and its
// undo, as the section makes them (one applyEdit per pick or Clear); the saved rows read back through parseStoredObject.
// Expected values: the cabinet's four slots are the spec's "Cabinet boxes, doors and drawer fronts, end panels" and
// "hardware" (EZD-3121 keys box, fronts, end_panels, hardware); a slot names its selection by name and type.
import {
  parseStoredObject,
  sampleKitchenModel,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection } from '../../lib/selections/kinds';
import { createSelectionPicker, type PickerState } from '../../lib/selections/selection-picker';
import { catalogFor } from '../../server/messages/catalog';
import { objectSlots, slotChange } from '../materials/object-slots';
import { createModelStore, type ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { InspectorPanel } from './InspectorPanel';
import { MaterialSection, MaterialSectionView } from './MaterialSection';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const OAK = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
const WHITE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const GONE = '9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f';
const COMPANY_ROW = '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f';

const row = (id: string, kind: MaterialSelection['kind'], name: string, projectId: string | null = PROJECT) =>
  ({
    id,
    projectId,
    sourceSelectionId: null,
    kind,
    name,
    data: {},
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  }) as unknown as MaterialSelection;

const ROWS = [row(OAK, 'stone_slab', 'Calacatta slab'), row(WHITE, 'color', 'Alabaster')];
const READY: PickerState = { status: 'ready', project: ROWS, company: [row(COMPANY_ROW, 'color', 'Agreeable Gray', null)] };

const kitchen = (): Map<string, ObjectValue> =>
  new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );

const idOf = (objects: Objects, type: string) => [...objects].find(([, v]) => v.type === type)![0];

function reload(objects: Objects): ModelObject[] {
  const saved = JSON.parse(
    JSON.stringify([...objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }))),
  ) as StoredObject[];
  return saved.map((s) => {
    const r = parseStoredObject(s);
    expect(r.ok, s.type).toBe(true);
    return (r as { ok: true; object: ModelObject }).object;
  });
}

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

const view = (objects: Objects, id: string, state: PickerState, canEdit = true) =>
  wrap(<MaterialSectionView slots={objectSlots(objects, id)} state={state} canEdit={canEdit} open />);

function panel(store: ModelStore, id: string, canEdit = true, projectId: string | null = PROJECT) {
  const ui = { ids: [id], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return wrap(
    <InspectorPanel
      store={store}
      selection={selection}
      canEdit={canEdit}
      drawing={null}
      {...(projectId === null ? {} : { projectId })}
    />,
  );
}

const slotEls = (html: string) => elements(html, 'inspector-material-slot');
const valueOf = (html: string, key: string) => {
  const el = slotEls(html).find((s) => attr(s.attrs, 'data-slot') === key)!;
  return textOf(elements(el.inner, 'inspector-material-value')[0]!.inner);
};

/** A fetch stub that answers both lists and counts every request by address. */
function stubFetch(project: MaterialSelection[] = ROWS, company: MaterialSelection[] = []) {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    const selections = url.startsWith('/api/company/') ? company : project;
    return new Response(JSON.stringify({ selections }), { status: 200 });
  };
  return { calls, fetcher };
}

const settle = async (picker: { get(): PickerState }) => {
  for (let i = 0; i < 20 && picker.get().status === 'loading'; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('EZD-3125 AC-EZD-3125-1 a cabinet shows its four slots and a pick fills only one', () => {
  it('the selected cabinet box shows a folded Material section under its panel', () => {
    const store = createModelStore({ objects: kitchen() });
    const html = panel(store, idOf(store.getState().objects, 'cabinet_box'));
    const section = elements(html, 'inspector-material');
    expect(section).toHaveLength(1);
    expect(attr(section[0]!.attrs, 'open')).toBeNull();
    expect(textOf(section[0]!.inner)).toBe('Material');
  });

  it('opened, it lists box, fronts, end panels and hardware, each neutral before a pick', () => {
    const store = createModelStore({ objects: kitchen() });
    const objects = store.getState().objects;
    const html = view(objects, idOf(objects, 'cabinet_box'), READY);
    const slots = slotEls(html);
    expect(slots.map((s) => attr(s.attrs, 'data-slot'))).toEqual(['box', 'fronts', 'end_panels', 'hardware']);
    expect(elements(html, 'inspector-material-label').map((l) => textOf(l.inner))).toEqual([
      'Box',
      'Fronts',
      'End panels',
      'Hardware',
    ]);
    for (const k of ['box', 'fronts', 'end_panels', 'hardware']) expect(valueOf(html, k)).toBe('Neutral (no selection)');
    // The picker lists the project's selections, then the company catalog's (EZD-3131).
    const picker = elements(html, 'inspector-material-picker')[0]!.inner;
    expect(picker).toContain('label="This project"');
    expect(picker).toContain('Calacatta slab · Stone or slab');
    expect(picker).toContain('label="Company catalog"');
    expect(picker).toContain(`value="company:${COMPANY_ROW}"`);
  });

  it('picking a selection for fronts stores its id in fronts only, shows its name, is one undo step and survives reload', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    const before = store.getState().objects.get(id);
    const change = slotChange(store.getState().objects, id, 'fronts', OAK)!;
    store.applyEdit([change]);
    expect(store.getState().past).toHaveLength(1);

    const html = view(store.getState().objects, id, READY);
    expect(valueOf(html, 'fronts')).toBe('Calacatta slab · Stone or slab');
    for (const k of ['box', 'end_panels', 'hardware']) expect(valueOf(html, k)).toBe('Neutral (no selection)');

    const back = reload(store.getState().objects).find((o) => o.id === id)!;
    expect(((back.data as { attributes: unknown }).attributes as { materials?: unknown }).materials).toEqual({ fronts: { selectionId: OAK } });

    store.undo();
    expect(store.getState().objects.get(id)).toEqual(before);
  });
});

describe('EZD-3125 AC-EZD-3125-2 Clear and a deleted selection', () => {
  it('Clear returns the slot to empty in one undo step', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    const before = store.getState().objects.get(id);
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', OAK)!]);
    expect(elements(view(store.getState().objects, id, READY), 'inspector-material-clear')).toHaveLength(1);
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', null)!]);
    expect(store.getState().past).toHaveLength(2);
    expect(store.getState().objects.get(id)).toEqual(before);
    const html = view(store.getState().objects, id, READY);
    expect(valueOf(html, 'fronts')).toBe('Neutral (no selection)');
    expect(elements(html, 'inspector-material-clear')).toHaveLength(0);
  });

  it('a slot whose selection row no longer exists shows as empty, with no error', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'hardware', GONE)!]);
    const html = view(store.getState().objects, id, READY);
    expect(valueOf(html, 'hardware')).toBe('Neutral (no selection)');
    expect(html).not.toContain('role="alert"');
    const picker = elements(html, 'inspector-material-picker')[3]!;
    expect(attr(picker.attrs, 'aria-label')).toBe('Hardware selection');
  });
});

describe('EZD-3125 AC-EZD-3125-3 read only, and the request only on open', () => {
  it('a member without Edit model sees the slots as text with no picker', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', OAK)!]);
    const html = view(store.getState().objects, id, READY, false);
    expect(slotEls(html)).toHaveLength(4);
    expect(valueOf(html, 'fronts')).toBe('Calacatta slab · Stone or slab');
    expect(html).not.toContain('<select');
    expect(elements(html, 'inspector-material-clear')).toHaveLength(0);
    expect(elements(html, 'inspector-material-save-catalog')).toHaveLength(0);
  });

  it('no request is made until the section is opened; each open reads the lists once', async () => {
    const { calls, fetcher } = stubFetch();
    const picker = createSelectionPicker(fetcher, PROJECT);
    // Rendering the folded section, with the same stub, reads nothing.
    const store = createModelStore({ objects: kitchen() });
    const html = wrap(
      <MaterialSection
        store={store}
        objects={store.getState().objects}
        id={idOf(store.getState().objects, 'cabinet_box')}
        canEdit
        projectId={PROJECT}
        fetcher={fetcher}
      />,
    );
    expect(elements(html, 'inspector-material')).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(picker.get()).toEqual({ status: 'closed' });

    picker.open();
    picker.open();
    await settle(picker);
    expect(calls.sort()).toEqual(['/api/company/material-selections', `/api/projects/${PROJECT}/material-selections`]);
    expect(picker.get()).toMatchObject({ status: 'ready', project: ROWS });

    // Folded again, nothing more; opened again, read again once.
    picker.close();
    expect(calls).toHaveLength(2);
    picker.open();
    await settle(picker);
    expect(calls).toHaveLength(4);
  });

  it('the opened section shows a loading line, then a failure note when the project list cannot be read', async () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    expect(elements(view(store.getState().objects, id, { status: 'loading' }), 'inspector-material-loading')).toHaveLength(1);
    const picker = createSelectionPicker(async () => new Response('{}', { status: 500 }), PROJECT);
    picker.open();
    await settle(picker);
    expect(picker.get()).toEqual({ status: 'failed' });
    expect(textOf(elements(view(store.getState().objects, id, picker.get()), 'inspector-material-failed')[0]!.inner)).toBe(
      "Selections couldn't be loaded.",
    );
  });

  it('a company selection chosen here becomes the project copy the slot holds', async () => {
    const COPY = '3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a';
    const company = [row(COMPANY_ROW, 'color', 'Agreeable Gray', null)];
    const calls: { url: string; body?: string }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
      if (init?.method === 'POST')
        return new Response(JSON.stringify({ selection: { ...company[0], id: COPY, projectId: PROJECT } }), {
          status: 201,
        });
      return new Response(JSON.stringify({ selections: url.startsWith('/api/company/') ? company : ROWS }), {
        status: 200,
      });
    };
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await settle(picker);
    expect(await picker.chooseCompany(COMPANY_ROW)).toEqual({ selectionId: COPY });
    expect(calls.at(-1)).toEqual({
      url: `/api/projects/${PROJECT}/material-selections`,
      body: JSON.stringify({ sourceSelectionId: COMPANY_ROW }),
    });
    // No second read of the lists: the copy joins the project's rows.
    expect(calls).toHaveLength(3);
    const s = picker.get();
    expect(s.status === 'ready' && s.project.map((r) => r.id)).toEqual([OAK, WHITE, COPY]);
  });

  it('with no project the inspector shows no Material section', () => {
    const store = createModelStore({ objects: kitchen() });
    const html = panel(store, idOf(store.getState().objects, 'cabinet_box'), true, null);
    expect(elements(html, 'inspector-material')).toHaveLength(0);
  });
});

// EZD-3132 (ticket spec_ref "Selecting a zone opens the Material section of EZD-3125 for that zone's slot"): the slot
// the Elevation drawing picked is marked; the others are not. The opening itself is e2e/elevation-zones.spec.ts.
describe('EZD-3132 the zone picked on the elevation is the marked slot', () => {
  it('a wall with two bands on its left face marks only the picked band', () => {
    const objects = kitchen();
    const wallId = [...objects].find(([, v]) => v.type === 'wall' && v.data.status !== 'demo')![0];
    const wall = objects.get(wallId)!;
    const B1 = 'b0000000-0000-4000-8000-000000000001';
    const B2 = 'b0000000-0000-4000-8000-000000000002';
    const faces = { left: [{ id: B1, top: 36, selectionId: WHITE }, { id: B2, top: null, selectionId: null }], right: [] };
    objects.set(wallId, { ...wall, data: { ...wall.data, attributes: { ...(wall.data.attributes as object), faces } } });
    const html = wrap(
      <MaterialSectionView slots={objectSlots(objects, wallId)} state={READY} canEdit open focusKey={`faces.left.${B2}`} />,
    );
    const marked = slotEls(html).filter((s) => attr(s.attrs, 'data-focused') === 'true');
    expect(marked.map((s) => attr(s.attrs, 'data-slot'))).toEqual([`faces.left.${B2}`]);
    expect(slotEls(html)).toHaveLength(2);
    expect(valueOf(html, `faces.left.${B1}`)).toBe('Alabaster · Color');
  });
});
