// EZD-3129 AC-EZD-3129-1..3 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein
// direction"; "Image at true size; the user can place where it falls"; ticket "The inspector's Material section gets
// Offset X and Offset Y fields for a slot holding a slab; each change is one undo step"; vault/build/assumptions/
// EZD-3129.md). The slab form's check and record (stone-slab-form.ts), the picker's multipart save with a stub fetch,
// the form and the Material section markup in the real office catalog (English), the record through the routes' zod
// check, and the Offset X and Offset Y edits through the model store and its undo. Expected values: sizes from the
// feet-and-inches forms of packages/geometry/src/length.ts (10' 6" = 126", 5' 3" = 63"), the AC's 126 x 63 slab and its
// placement of x 10 in.
import { parseStoredObject, type ModelObject, type StoredObject } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import v9 from '../../../../packages/geometry/src/schema/samples/v9.json';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection } from '../../lib/selections/kinds';
import { parseSelectionInput } from '../../lib/selections/material-selection';
import { createSelectionPicker } from '../../lib/selections/selection-picker';
import { catalogFor } from '../../server/messages/catalog';
import { objectSlots, placementChange, slotChange } from '../materials/object-slots';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { MaterialSectionView } from './MaterialSection';
import {
  EMPTY_STONE_SLAB_FORM,
  offsetOf,
  offsetText,
  slabSaveFailureOf,
  stoneSlabFormErrors,
  stoneSlabFormOf,
  stoneSlabInputOf,
  type StoneSlabFormValues,
} from './stone-slab-form';
import { StoneSlabFormView } from './StoneSlabForm';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const SLAB = '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d';
const PAINT = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const COUNTER_A = '11111111-1111-4111-8111-111111111111';
const COUNTER_B = '22222222-2222-4222-8222-222222222222';
const K = 'office.inspector.selections.stone_slab.error';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PHOTO = { size: PNG.byteLength, head: PNG };

const FILLED: StoneSlabFormValues = { name: 'Calacatta slab', width: `10' 6"`, height: '63"', vein: 'vertical' };
const RECORD = {
  kind: 'stone_slab',
  name: 'Calacatta slab',
  data: { imagePath: null, width: 126, height: 63, vein: 'vertical' },
} as const;

const saved = (): MaterialSelection =>
  ({
    id: SLAB,
    projectId: PROJECT,
    sourceSelectionId: null,
    ...RECORD,
    data: { ...RECORD.data, imagePath: `t/${PROJECT}/selections/${SLAB}/a.webp` },
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  }) as MaterialSelection;
const paint = (): MaterialSelection =>
  ({
    id: PAINT,
    projectId: PROJECT,
    sourceSelectionId: null,
    kind: 'color',
    name: 'Alabaster',
    data: { brand: null, code: null, hex: '#f2efe6', sheen: null },
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  }) as MaterialSelection;
const READY = { status: 'ready' as const, project: [saved(), paint()], company: [] };

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

/** Two countertop pieces (the committed v9 sample's piece, twice), both holding the one slab selection. */
function twoCounters(): Map<string, ObjectValue> {
  const piece = (v9 as unknown as { objects: StoredObject[] }).objects.find((o) => o.type === 'countertop_piece')!;
  const objects = new Map<string, ObjectValue>();
  for (const id of [COUNTER_A, COUNTER_B]) {
    const data = structuredClone(piece.data) as Record<string, unknown>;
    objects.set(id, { type: piece.type, schemaVersion: piece.schema_version, data });
  }
  return objects;
}
function filled(): ReturnType<typeof createModelStore> {
  const store = createModelStore({ objects: twoCounters() });
  for (const id of [COUNTER_A, COUNTER_B]) store.applyEdit([slotChange(store.getState().objects, id, 'counter', SLAB)!]);
  return store;
}
function reload(objects: Objects, id: string): ModelObject {
  const v = objects.get(id)!;
  const r = parseStoredObject(
    JSON.parse(JSON.stringify({ id, type: v.type, schema_version: v.schemaVersion, data: v.data })) as StoredObject,
  );
  expect(r.ok, v.type).toBe(true);
  return (r as { ok: true; object: ModelObject }).object;
}
const materialsOf = (o: ModelObject) => (o.data as { attributes: { materials?: unknown } }).attributes.materials;

describe('EZD-3129 the stone or slab record', () => {
  it('saving makes kind stone_slab with the image, real width and height in inches, and the vein direction', () => {
    expect(stoneSlabFormErrors(FILLED, PHOTO, 'new')).toEqual({});
    expect(stoneSlabInputOf(FILLED)).toEqual(RECORD);
    expect(parseSelectionInput(stoneSlabInputOf(FILLED))).toEqual(RECORD);
    expect(stoneSlabInputOf({ ...FILLED, vein: 'horizontal', width: `5' 3"`, height: `10' 6"` })!.data).toEqual({
      imagePath: null,
      width: 63,
      height: 126,
      vein: 'horizontal',
    });
  });

  it('a size of zero, an empty name or size, no photo for a new one and an unknown vein are refused', () => {
    const errors = stoneSlabFormErrors({ name: ' ', width: '0', height: '', vein: 'diagonal' as never }, null, 'new');
    expect(errors).toEqual({
      name: `${K}.name_required`,
      width: 'office.inspector.selections.product_image.error.size_zero',
      height: 'office.inspector.selections.product_image.error.size_required',
      vein: `${K}.vein`,
      photo: 'office.inspector.selections.product_image.error.photo_required',
    });
    expect(stoneSlabInputOf({ ...FILLED, width: '0' })).toBeNull();
    // An edit keeps the stored photo.
    expect(stoneSlabFormErrors(FILLED, null, 'edit')).toEqual({});
  });

  it('Edit stone or slab fills the form with the saved values, the sizes in feet and inches', () => {
    expect(stoneSlabFormOf(saved())).toEqual({ name: 'Calacatta slab', width: `10' 6"`, height: `5' 3"`, vein: 'vertical' });
    expect(stoneSlabFormOf(paint())).toEqual(EMPTY_STONE_SLAB_FORM);
  });

  it("the server's photo refusals name the photo; others are the slab form's message", () => {
    expect(slabSaveFailureOf({ status: 403 })).toBe('error.not_authorized');
    expect(slabSaveFailureOf({ status: 400, code: 'file_type' })).toBe(
      'office.inspector.selections.product_image.error.photo_type',
    );
    expect(slabSaveFailureOf({ status: 400, code: 'file_too_large' })).toBe(
      'office.inspector.selections.product_image.error.photo_size',
    );
    expect(slabSaveFailureOf({ status: 500 })).toBe('office.inspector.selections.stone_slab.save_failed');
  });

  it('a new slab posts the record and its photo as multipart to the product image route', async () => {
    const calls: { url: string; method: string; body?: BodyInit | null }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ?? null });
      if (init?.method === 'POST') return new Response(JSON.stringify({ selection: saved() }), { status: 201 });
      return new Response(JSON.stringify({ selections: [] }), { status: 200 });
    };
    const picker = createSelectionPicker(fetcher, PROJECT);
    const r = await picker.saveProductImage(stoneSlabInputOf(FILLED)!, new Blob([PNG], { type: 'image/png' }), null);
    expect(r).toEqual({ ok: true, selection: saved() });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe(`/api/projects/${PROJECT}/material-selections/product-image`);
    const form = post.body as FormData;
    expect(JSON.parse(form.get('selection') as string)).toEqual(RECORD);
    expect(new Uint8Array(await (form.get('file') as Blob).arrayBuffer())).toEqual(PNG);
  });

  it('each field has its label and the vein its two choices; refusals show beside their fields', () => {
    const html = wrap(
      <StoneSlabFormView
        mode="new"
        idBase="s"
        values={{ ...EMPTY_STONE_SLAB_FORM, width: '0' }}
        errors={{ width: 'office.inspector.selections.product_image.error.size_zero' }}
      />,
    );
    const labels = [...html.matchAll(/<label[^>]*>(.*?)<\/label>/g)].map((m) => textOf(m[1]!));
    expect(labels).toEqual(['Slab photo', 'Name', 'Real width', 'Real height', 'Vein direction', 'Product link (optional)']);
    const options = [...html.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => textOf(m[1]!));
    expect(options).toEqual(['Horizontal', 'Vertical']);
    expect(textOf(elements(html, 'stone-slab-form-error-width')[0]!.inner)).toBe('Enter a size above zero.');
    expect(attr(elements(html, 'stone-slab-form-file')[0]!.attrs, 'type')).toBe('file');
  });
});

describe('EZD-3129 the Material section: New and Edit stone or slab, Offset X and Offset Y', () => {
  it('with Edit model every slot has New stone or slab; a slot holding one has Edit stone or slab and the offsets', () => {
    const store = filled();
    store.applyEdit([placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: 0 })!]);
    const slots = objectSlots(store.getState().objects, COUNTER_A);
    const html = wrap(
      <MaterialSectionView
        slots={slots}
        state={READY}
        canEdit
        open
        slabForm={{ key: 'counter', mode: 'edit' }}
      />,
    );
    expect(textOf(elements(html, 'inspector-material-new-stone-slab')[0]!.inner)).toBe('New stone or slab');
    expect(textOf(elements(html, 'inspector-material-edit-stone-slab')[0]!.inner)).toBe('Edit stone or slab');
    expect(elements(html, 'stone-slab-form')).toHaveLength(1);
    expect(attr(elements(html, 'stone-slab-form')[0]!.attrs, 'data-mode')).toBe('edit');
    const offsets = elements(html, 'inspector-material-offset')[0]!.inner;
    expect(offsets).toContain('Offset X');
    expect(offsets).toContain('Offset Y');
    // wrap() turns &quot; back into ", which ends the attribute early; read the values before it does.
    const raw = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <MaterialSectionView slots={slots} state={READY} canEdit open />
      </MessagesProvider>,
    );
    expect(attr(elements(raw, 'inspector-material-offset-x')[0]!.attrs, 'value')).toBe('10&quot;');
    expect(attr(elements(raw, 'inspector-material-offset-y')[0]!.attrs, 'value')).toBe('0&quot;');
  });

  it('a slot holding another kind shows no offsets and no Edit stone or slab; no offsets on a slot with no selection', () => {
    const store = createModelStore({ objects: twoCounters() });
    const empty = wrap(
      <MaterialSectionView slots={objectSlots(store.getState().objects, COUNTER_A)} state={READY} canEdit open />,
    );
    expect(elements(empty, 'inspector-material-offset')).toHaveLength(0);
    store.applyEdit([slotChange(store.getState().objects, COUNTER_A, 'counter', PAINT)!]);
    const html = wrap(
      <MaterialSectionView slots={objectSlots(store.getState().objects, COUNTER_A)} state={READY} canEdit open />,
    );
    expect(elements(html, 'inspector-material-offset')).toHaveLength(0);
    expect(elements(html, 'inspector-material-edit-stone-slab')).toHaveLength(0);
  });

  it('without Edit model the offsets show but cannot be typed in, and there is no slab form button', () => {
    const store = filled();
    const html = wrap(
      <MaterialSectionView slots={objectSlots(store.getState().objects, COUNTER_A)} state={READY} canEdit={false} open />,
    );
    expect(elements(html, 'inspector-material-new-stone-slab')).toHaveLength(0);
    expect(attr(elements(html, 'inspector-material-offset-x')[0]!.attrs, 'disabled')).not.toBeUndefined();
  });
});

describe('EZD-3129 Offset X and Offset Y edits', () => {
  it('typed offsets: feet and inches, 0 and a leading minus; other text is refused', () => {
    expect(offsetOf('10"')).toEqual({ inches: 10 });
    expect(offsetOf(`1' 2 1/2"`)).toEqual({ inches: 14.5 });
    expect(offsetOf('0')).toEqual({ inches: 0 });
    expect(offsetOf('-6"')).toEqual({ inches: -6 });
    expect(offsetOf('-0')).toEqual({ inches: 0 });
    for (const t of ['', 'ten', '--6', '6 ft'])
      expect(offsetOf(t), t).toEqual({ error: 'office.inspector.selections.stone_slab.offset_format' });
    // length.test.ts T13/T14: under a foot is inches alone (6.5 -> 6 1/2", 0 -> 0").
    expect(offsetText(10)).toBe('10"');
    expect(offsetText(-6)).toBe('-6"');
    expect(offsetText(0)).toBe('0"');
    expect(offsetText(-14.5)).toBe(`-1' 2 1/2"`);
  });

  it('each offset change is one undo step and survives reload; the slot with no placement reads 0, 0', () => {
    const store = filled();
    expect(objectSlots(store.getState().objects, COUNTER_A)[0]!.placement).toBeNull();
    const steps = store.getState().past.length;
    const before = store.getState().objects.get(COUNTER_A);

    store.applyEdit([placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: 0 })!]);
    expect(store.getState().past).toHaveLength(steps + 1);
    expect(materialsOf(reload(store.getState().objects, COUNTER_A))).toEqual({
      counter: { selectionId: SLAB, placement: { x: 10, y: 0 } },
    });
    const afterX = store.getState().objects.get(COUNTER_A);
    store.applyEdit([placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: -2 })!]);
    expect(store.getState().past).toHaveLength(steps + 2);

    store.undo();
    expect(store.getState().objects.get(COUNTER_A)).toEqual(afterX);
    store.undo();
    expect(store.getState().objects.get(COUNTER_A)).toEqual(before);
  });

  it('no change (and so no undo step) for the same value, 0, 0 on an unset slot, an empty slot or a wall zone', () => {
    const store = filled();
    expect(placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 0, y: 0 })).toBeNull();
    store.applyEdit([placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: 0 })!]);
    expect(placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: 0 })).toBeNull();
    expect(placementChange(store.getState().objects, COUNTER_A, 'counter', { x: Number.NaN, y: 0 })).toBeNull();
    expect(placementChange(store.getState().objects, COUNTER_A, 'nope', { x: 1, y: 0 })).toBeNull();
    const bare = createModelStore({ objects: twoCounters() });
    expect(placementChange(bare.getState().objects, COUNTER_A, 'counter', { x: 1, y: 0 })).toBeNull();
  });

  it('two counters using one slab selection keep separate placements', () => {
    const store = filled();
    store.applyEdit([placementChange(store.getState().objects, COUNTER_A, 'counter', { x: 10, y: 0 })!]);
    store.applyEdit([placementChange(store.getState().objects, COUNTER_B, 'counter', { x: -20, y: 1.5 })!]);
    expect(materialsOf(reload(store.getState().objects, COUNTER_A))).toEqual({
      counter: { selectionId: SLAB, placement: { x: 10, y: 0 } },
    });
    expect(materialsOf(reload(store.getState().objects, COUNTER_B))).toEqual({
      counter: { selectionId: SLAB, placement: { x: -20, y: 1.5 } },
    });
  });
});
