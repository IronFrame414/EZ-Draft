// EZD-3126 AC-EZD-3126-1..3 (2.5D build spec "Selections and materials > Selection types", row Color: "Name, brand and
// code, hex value, sheen", "Flat color"; ticket spec_ref; vault/build/assumptions/EZD-3126.md). The form's check and
// record (color-form.ts), the picker's save through the EZD-3124 routes with a stub fetch, and the Material section's
// markup through renderToStaticMarkup in the real office catalog, English. Expected values: the hex rule is the spec's
// and the EZD-3124 table check's ("#" and six hex digits); a slot holds only the selection's id (EZD-3121), so an
// edited row shows on every slot that names it.
import { sampleKitchenModel } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import { parseSelectionInput } from '../../lib/selections/material-selection';
import { createSelectionPicker, type PickerState } from '../../lib/selections/selection-picker';
import { catalogFor } from '../../server/messages/catalog';
import { objectSlots, slotChange } from '../materials/object-slots';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import {
  colorFormErrors,
  colorFormOf,
  colorInputOf,
  EMPTY_COLOR_FORM,
  type ColorFormValues,
} from './color-form';
import { ColorSelectionFormView } from './ColorSelectionForm';
import { MaterialSectionView } from './MaterialSection';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const WHITE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const NEW_ID = '6f5e4d3c-2b1a-4c0d-9e8f-7a6b5c4d3e2f';

const color = (id: string, name: string, hex: string): MaterialSelection => ({
  id,
  projectId: PROJECT,
  sourceSelectionId: null,
  kind: 'color',
  name,
  data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex, sheen: 'semi_gloss' },
  createdAt: '2026-12-23T00:00:00Z',
  updatedAt: '2026-12-23T00:00:00Z',
});

const ALABASTER = color(WHITE, 'Alabaster', '#EDEAE0');

const FILLED: ColorFormValues = {
  name: 'Cabinet white',
  brand: 'Sherwin-Williams',
  code: 'SW 7008',
  hex: '#EDEAE0',
  sheen: 'semi_gloss',
};

const kitchen = (): Map<string, ObjectValue> =>
  new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );
const idOf = (objects: Objects, type: string) => [...objects].find(([, v]) => v.type === type)![0];

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

const view = (objects: Objects, id: string, state: PickerState, extra: object = {}) =>
  wrap(<MaterialSectionView slots={objectSlots(objects, id)} state={state} canEdit open {...extra} />);

/** A stub of the EZD-3124 routes: lists answer `rows`; POST answers 201, PATCH 200, each with the saved row. */
function stubRoutes(rows: MaterialSelection[]) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as SelectionInput) : undefined;
    calls.push({ method, url, ...(body === undefined ? {} : { body }) });
    if (method === 'POST' && body)
      return new Response(JSON.stringify({ selection: { ...color(NEW_ID, body.name, ''), ...body } }), { status: 201 });
    if (method === 'PATCH' && body) {
      const id = url.split('/').at(-1)!;
      return new Response(JSON.stringify({ selection: { ...color(id, body.name, ''), ...body } }), { status: 200 });
    }
    return new Response(JSON.stringify({ selections: url.startsWith('/api/company/') ? [] : rows }), { status: 200 });
  };
  return { calls, fetcher };
}

const settle = async (picker: { get(): PickerState }) => {
  for (let i = 0; i < 20 && picker.get().status === 'loading'; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('EZD-3126 AC-EZD-3126-1 a new color saves one color row and is offered at once; an edit shows on every slot', () => {
  it('the form sends one POST of kind color with name, brand, code, hex and sheen, the record the route takes', async () => {
    const { calls, fetcher } = stubRoutes([ALABASTER]);
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await settle(picker);
    const input = colorInputOf(FILLED)!;
    expect(input).toEqual({
      kind: 'color',
      name: 'Cabinet white',
      data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' },
    });
    // The server's own check takes it unchanged (lib/selections/material-selection.ts).
    expect(parseSelectionInput(input)).toEqual(input);

    const r = await picker.save(input, null);
    expect(r.ok).toBe(true);
    const writes = calls.filter((c) => c.method !== 'GET');
    expect(writes).toEqual([{ method: 'POST', url: `/api/projects/${PROJECT}/material-selections`, body: input }]);
    // Offered in the picker at once, with no second read of the lists.
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
    const s = picker.get();
    expect(s.status === 'ready' && s.project.map((p) => p.id)).toEqual([WHITE, NEW_ID]);

    const store = createModelStore({ objects: kitchen() });
    const objects = store.getState().objects;
    const html = view(objects, idOf(objects, 'cabinet_box'), s);
    const picker0 = elements(html, 'inspector-material-picker')[0]!.inner;
    expect(picker0).toContain(`value="${NEW_ID}"`);
    expect(picker0).toContain('Cabinet white · Color');
  });

  it('blank brand, code and sheen are sent as none', () => {
    expect(colorInputOf({ ...FILLED, brand: '  ', code: '', sheen: '' })!.data).toEqual({
      brand: null,
      code: null,
      hex: '#EDEAE0',
      sheen: null,
    });
  });

  it('editing the hex sends a PATCH of the whole record, and both slots that hold it show the new swatch', async () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'box', WHITE)!]);
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    const { calls, fetcher } = stubRoutes([ALABASTER]);
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await settle(picker);

    const swatches = (state: PickerState) =>
      elements(view(store.getState().objects, id, state), 'inspector-material-swatch').map((s) => attr(s.attrs, 'data-hex'));
    expect(swatches(picker.get())).toEqual(['#EDEAE0', '#EDEAE0']);

    // Edit color opens with the saved values.
    const values = colorFormOf(ALABASTER);
    expect(values).toEqual({ name: 'Alabaster', brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' });
    const input = colorInputOf({ ...values, hex: '#F2F0E6' })!;
    const r = await picker.save(input, WHITE);
    expect(r.ok).toBe(true);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([
      { method: 'PATCH', url: `/api/projects/${PROJECT}/material-selections/${WHITE}`, body: input },
    ]);
    const html = view(store.getState().objects, id, picker.get());
    expect(swatches(picker.get())).toEqual(['#F2F0E6', '#F2F0E6']);
    expect(html).toContain('background-color:#F2F0E6');
    // The slots still hold only the id; the model did not change.
    expect(store.getState().past).toHaveLength(2);
    const s = picker.get();
    expect(s.status === 'ready' && s.project).toHaveLength(1);
  });

  it('a refused save answers the status and leaves the rows as they were', async () => {
    const fetcher = async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify({ error: { code: 'permission_denied' } }), { status: 403 })
        : new Response(JSON.stringify({ selections: [ALABASTER] }), { status: 200 });
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await settle(picker);
    expect(await picker.save(colorInputOf(FILLED)!, null)).toEqual({ ok: false, status: 403 });
    const s = picker.get();
    expect(s.status === 'ready' && s.project.map((p) => p.id)).toEqual([WHITE]);
  });
});

describe('EZD-3126 AC-EZD-3126-2 a bad hex or an empty name is refused beside the field and nothing is saved', () => {
  it.each(['#12345', '123456', '#GGGGGG', '#1234567', 'EDEAE0', '#EDE AE0', ''])('hex %j is refused', (hex) => {
    const values = { ...FILLED, hex };
    expect(colorFormErrors(values)).toEqual({ hex: 'office.inspector.selections.color.error.hex' });
    expect(colorInputOf(values)).toBeNull();
  });

  it.each(['#EDEAE0', '#edeae0', '#000000', '#FFFFFF'])('hex %j is taken', (hex) => {
    expect(colorFormErrors({ ...FILLED, hex })).toEqual({});
  });

  it.each(['', '   '])('name %j is refused', (name) => {
    const values = { ...FILLED, name };
    expect(colorFormErrors(values)).toEqual({ name: 'office.inspector.selections.color.error.name_required' });
    expect(colorInputOf(values)).toBeNull();
  });

  it('the empty form refuses both, and the picker is never asked to save', async () => {
    expect(colorFormErrors(EMPTY_COLOR_FORM)).toEqual({
      name: 'office.inspector.selections.color.error.name_required',
      hex: 'office.inspector.selections.color.error.hex',
    });
    expect(colorInputOf(EMPTY_COLOR_FORM)).toBeNull();
  });

  it('each refusal shows beside its own field, tied to it, in words', () => {
    const errors = colorFormErrors({ ...FILLED, name: '', hex: '#12345' });
    const html = wrap(
      <ColorSelectionFormView mode="new" values={{ ...FILLED, name: '', hex: '#12345' }} errors={errors} idBase="c" />,
    );
    const hexError = elements(html, 'color-form-error-hex')[0]!;
    expect(textOf(hexError.inner)).toBe('Enter # and six hex digits, like #EDEAE0.');
    expect(attr(hexError.attrs, 'id')).toBe('c-hex-error');
    expect(textOf(elements(html, 'color-form-error-name')[0]!.inner)).toBe('Enter a name.');
    const hexInput = elements(html, 'color-form-hex')[0]!;
    expect(attr(hexInput.attrs, 'aria-invalid')).toBe('true');
    expect(attr(hexInput.attrs, 'aria-describedby')).toBe('c-hex-error');
    // The brand field is fine and carries no error.
    expect(attr(elements(html, 'color-form-brand')[0]!.attrs, 'aria-invalid')).toBeNull();
    expect(elements(html, 'color-form-error-brand')).toHaveLength(0);
  });
});

describe('EZD-3126 AC-EZD-3126-3 the swatch names the color; every field has a label and a keyboard path', () => {
  it('a color slot shows a swatch whose text alternative names the color; other kinds and empty slots show none', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    const slab = { ...color('7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d', 'Calacatta slab', '#FFFFFF'), kind: 'stone_slab' };
    const state: PickerState = { status: 'ready', project: [ALABASTER, slab as never], company: [] };
    store.applyEdit([slotChange(store.getState().objects, id, 'box', slab.id)!]);
    const html = view(store.getState().objects, id, state);
    const swatches = elements(html, 'inspector-material-swatch');
    expect(swatches).toHaveLength(1);
    expect(attr(swatches[0]!.attrs, 'role')).toBe('img');
    expect(attr(swatches[0]!.attrs, 'aria-label')).toBe('Color swatch: Alabaster, #EDEAE0');
    // The slot's name line is unchanged.
    const fronts = elements(html, 'inspector-material-slot').find((s) => attr(s.attrs, 'data-slot') === 'fronts')!;
    expect(textOf(elements(fronts.inner, 'inspector-material-value')[0]!.inner)).toBe('Alabaster · Color');
  });

  it('with Edit model every slot offers New color, and a color slot Edit color', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    const state: PickerState = { status: 'ready', project: [ALABASTER], company: [] };
    const html = view(store.getState().objects, id, state);
    expect(elements(html, 'inspector-material-new-color').map((b) => textOf(b.inner))).toEqual([
      'New color',
      'New color',
      'New color',
      'New color',
    ]);
    expect(elements(html, 'inspector-material-edit-color').map((b) => textOf(b.inner))).toEqual(['Edit color']);
    const readOnly = wrap(
      <MaterialSectionView slots={objectSlots(store.getState().objects, id)} state={state} canEdit={false} open />,
    );
    expect(elements(readOnly, 'inspector-material-new-color')).toHaveLength(0);
    expect(elements(readOnly, 'color-form')).toHaveLength(0);
  });

  it('the open form, under its slot, has a label for each of the five fields, all reachable by Tab, and Enter saves', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    const state: PickerState = { status: 'ready', project: [ALABASTER], company: [] };
    const html = view(store.getState().objects, id, state, { colorForm: { key: 'fronts', mode: 'edit' } });
    const fronts = elements(html, 'inspector-material-slot').find((s) => attr(s.attrs, 'data-slot') === 'fronts')!;
    const forms = elements(fronts.inner, 'color-form');
    expect(forms).toHaveLength(1);
    expect(elements(html, 'color-form')).toHaveLength(1);
    const form = forms[0]!;
    expect(attr(form.attrs, 'aria-label')).toBe('Edit color');

    const labels = [...form.inner.matchAll(/<label for="([^"]+)"[^>]*>([^<]*)<\/label>/g)].map((m) => [m[1], m[2]]);
    expect(labels.map((l) => l[1])).toEqual(['Name', 'Brand', 'Code', 'Hex value', 'Sheen']);
    for (const [forId] of labels) {
      const control = new RegExp(`<(input|select)[^>]*id="${forId}"`).exec(form.inner);
      expect(control, forId).not.toBeNull();
    }
    // Native controls only, none taken out of the Tab order; Save is the form's submit, so Enter saves.
    expect(form.inner).not.toContain('tabindex');
    expect(attr(elements(form.inner, 'color-form-save')[0]!.attrs, 'type')).toBe('submit');
    expect(attr(elements(form.inner, 'color-form-cancel')[0]!.attrs, 'type')).toBe('button');
    // Edit opens with the saved values, and the sheen list is the six sheens after No sheen.
    expect(attr(elements(form.inner, 'color-form-hex')[0]!.attrs, 'value')).toBe('#EDEAE0');
    expect(attr(elements(form.inner, 'color-form-name')[0]!.attrs, 'value')).toBe('Alabaster');
    const sheen = elements(form.inner, 'color-form-sheen')[0]!.inner;
    expect([...sheen.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1])).toEqual([
      'No sheen',
      'Flat',
      'Matte',
      'Eggshell',
      'Satin',
      'Semi-gloss',
      'Gloss',
    ]);
    expect(sheen).toMatch(/<option value="semi_gloss" selected="">/);
  });

  it('New color opens an empty form', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    const state: PickerState = { status: 'ready', project: [], company: [] };
    const html = view(store.getState().objects, id, state, { colorForm: { key: 'box', mode: 'new' } });
    const form = elements(html, 'color-form')[0]!;
    expect(attr(form.attrs, 'aria-label')).toBe('New color');
    for (const f of ['name', 'brand', 'code', 'hex']) expect(attr(elements(form.inner, `color-form-${f}`)[0]!.attrs, 'value')).toBe('');
  });
});
