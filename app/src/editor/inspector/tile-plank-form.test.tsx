// EZD-3128 AC-EZD-3128-4 (2.5D build spec "Selection types", row Tile or plank: "One tile or plank image, size,
// layout pattern (stack, offset, herringbone, diagonal), grout width and color"; vault/build/assumptions/EZD-3128.md).
// The form's check and record (tile-plank-form.ts), the picker's multipart save with a stub fetch, the form and the
// Material section markup in the real office catalog (English), and the record through the routes' zod check.
// Expected values: sizes from the feet-and-inches forms of packages/geometry/src/length.ts (1' = 12", 2' = 24",
// 1/8" = 0.125"); the patterns are the spec's four.
import { sampleKitchenModel } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection } from '../../lib/selections/kinds';
import { parseSelectionInput } from '../../lib/selections/material-selection';
import { createSelectionPicker } from '../../lib/selections/selection-picker';
import { catalogFor } from '../../server/messages/catalog';
import { objectSlots } from '../materials/object-slots';
import type { Objects } from '../model/patches';
import { MaterialSectionView } from './MaterialSection';
import {
  EMPTY_TILE_PLANK_FORM,
  groutWidthOf,
  tilePlankFormErrors,
  tilePlankFormOf,
  tilePlankInputOf,
  tileSaveFailureOf,
  type TilePlankFormValues,
} from './tile-plank-form';
import { TilePlankFormView } from './TilePlankForm';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const NEW_ID = '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d';
const K = 'office.inspector.selections.tile_plank.error';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PHOTO = { size: PNG.byteLength, head: PNG };

const FILLED: TilePlankFormValues = {
  name: 'Ash plank',
  width: "1'",
  length: '24"',
  pattern: 'herringbone',
  groutWidth: '1/8"',
  groutColor: '#A0A0A0',
};

const RECORD = {
  kind: 'tile_plank',
  name: 'Ash plank',
  data: {
    imagePath: null,
    width: 12,
    length: 24,
    pattern: 'herringbone',
    groutWidth: 0.125,
    groutColor: '#a0a0a0',
  },
} as const;

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

const saved = (): MaterialSelection =>
  ({
    id: NEW_ID,
    projectId: PROJECT,
    sourceSelectionId: null,
    ...RECORD,
    data: { ...RECORD.data, imagePath: `t/${PROJECT}/selections/${NEW_ID}/a.webp` },
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  }) as MaterialSelection;

describe('EZD-3128 AC-EZD-3128-4 the tile or plank record', () => {
  it('saving makes kind tile_plank with the image, size, pattern, grout width and grout color', () => {
    expect(tilePlankFormErrors(FILLED, PHOTO, 'new')).toEqual({});
    expect(tilePlankInputOf(FILLED)).toEqual(RECORD);
    // The routes' own check takes it as it is.
    expect(parseSelectionInput(RECORD)).toEqual(RECORD);
    for (const pattern of ['stack', 'offset', 'herringbone', 'diagonal'] as const)
      expect(tilePlankInputOf({ ...FILLED, pattern })?.data).toMatchObject({ pattern });
  });

  it('a size of zero or less is refused, in the form and in the routes’ check', () => {
    for (const width of ['0', '0"', "0'"]) {
      expect(tilePlankFormErrors({ ...FILLED, width }, PHOTO, 'new').width).toBe(
        'office.inspector.selections.product_image.error.size_zero',
      );
      expect(tilePlankInputOf({ ...FILLED, width })).toBeNull();
    }
    expect(tilePlankFormErrors({ ...FILLED, length: '0' }, PHOTO, 'new').length).toBe(
      'office.inspector.selections.product_image.error.size_zero',
    );
    expect(tilePlankFormErrors({ ...FILLED, length: '' }, PHOTO, 'new').length).toBe(
      'office.inspector.selections.product_image.error.size_required',
    );
    for (const data of [
      { ...RECORD.data, width: 0 },
      { ...RECORD.data, length: 0 },
      { ...RECORD.data, width: -12 },
      { ...RECORD.data, length: -24 },
      { ...RECORD.data, groutWidth: -0.125 },
    ])
      expect(parseSelectionInput({ ...RECORD, data })).toBeNull();
  });

  it('a grout width of 0 is kept (butted tiles); an empty or unreadable one is refused', () => {
    expect(groutWidthOf('0')).toEqual({ inches: 0 });
    expect(tilePlankInputOf({ ...FILLED, groutWidth: '0' })?.data).toMatchObject({ groutWidth: 0 });
    expect(groutWidthOf('3/16"')).toEqual({ inches: 0.1875 });
    expect(groutWidthOf('')).toEqual({ error: `${K}.grout_required` });
    expect(groutWidthOf('wide')).toEqual({ error: `${K}.grout_format` });
  });

  it('a name, a known pattern, a hex grout color and a photo for a new one are required', () => {
    const e = tilePlankFormErrors(
      { ...FILLED, name: ' ', pattern: 'basket' as never, groutColor: 'gray' },
      null,
      'new',
    );
    expect(e).toEqual({
      name: `${K}.name_required`,
      pattern: `${K}.pattern`,
      groutColor: `${K}.grout_color`,
      photo: 'office.inspector.selections.product_image.error.photo_required',
    });
    expect(tilePlankFormErrors(FILLED, null, 'edit')).toEqual({});
  });

  it('Edit tile or plank fills the form with the saved values, the sizes in feet and inches', () => {
    expect(tilePlankFormOf(saved())).toEqual({
      name: 'Ash plank',
      width: `1' 0"`,
      length: `2' 0"`,
      pattern: 'herringbone',
      groutWidth: '1/8"',
      groutColor: '#a0a0a0',
    });
  });

  it("the server's photo refusals name the photo; others are the tile form's message", () => {
    expect(tileSaveFailureOf({ status: 400, code: 'file_type' })).toBe(
      'office.inspector.selections.product_image.error.photo_type',
    );
    expect(tileSaveFailureOf({ status: 403 })).toBe('error.not_authorized');
    expect(tileSaveFailureOf({ status: 500 })).toBe(
      'office.inspector.selections.tile_plank.save_failed',
    );
  });
});

describe('EZD-3128 the picker sends the tile photo', () => {
  it('a new tile or plank posts the record and the one photo as multipart and joins the rows', async () => {
    const calls: { url: string; method: string; body?: BodyInit | null }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ?? null });
      if (init?.method === 'POST')
        return new Response(JSON.stringify({ selection: saved() }), { status: 201 });
      return new Response(JSON.stringify({ selections: [] }), { status: 200 });
    };
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await new Promise((r) => setTimeout(r, 0));
    const r = await picker.saveProductImage(
      tilePlankInputOf(FILLED)!,
      new Blob([PNG], { type: 'image/png' }),
      null,
    );
    expect(r).toEqual({ ok: true, selection: saved() });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe(`/api/projects/${PROJECT}/material-selections/product-image`);
    const form = post.body as FormData;
    expect(JSON.parse(form.get('selection') as string)).toEqual(RECORD);
    expect(new Uint8Array(await (form.get('file') as Blob).arrayBuffer())).toEqual(PNG);
  });
});

describe('EZD-3128 the form and the Material section', () => {
  const kitchen = (): Map<string, ObjectValue> =>
    new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    );
  const idOf = (objects: Objects, type: string) =>
    [...objects].find(([, v]) => v.type === type)![0];

  it('each field has its label, the pattern its four choices, and refusals show beside their fields', () => {
    const html = wrap(
      <TilePlankFormView
        mode="new"
        idBase="t"
        values={{ ...EMPTY_TILE_PLANK_FORM, width: '0' }}
        errors={{
          width: 'office.inspector.selections.product_image.error.size_zero',
          groutWidth: `${K}.grout_format`,
        }}
      />,
    );
    const labels = [...html.matchAll(/<label[^>]*>(.*?)<\/label>/g)].map((m) => textOf(m[1]!));
    expect(labels).toEqual([
      'Tile photo',
      'Name',
      'Tile width',
      'Tile length',
      'Pattern',
      'Grout width',
      'Grout color',
      'Product link (optional)',
    ]);
    const options = [...html.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => textOf(m[1]!));
    expect(options).toEqual(['Stack', 'Offset', 'Herringbone', 'Diagonal']);
    expect(textOf(elements(html, 'tile-plank-form-error-width')[0]!.inner)).toBe(
      'Enter a size above zero.',
    );
    expect(textOf(elements(html, 'tile-plank-form-error-groutWidth')[0]!.inner)).toBe(
      'Use 0, 1/16", 1/8" or 3/16".',
    );
    expect(attr(elements(html, 'tile-plank-form-groutColor')[0]!.attrs, 'type')).toBe('color');
    expect(attr(elements(html, 'tile-plank-form-file')[0]!.attrs, 'type')).toBe('file');
  });

  it('with Edit model a slot has New tile or plank, and a slot holding one has Edit tile or plank', () => {
    const objects = kitchen();
    const id = idOf(objects, 'cabinet_box');
    const slots = objectSlots(objects, id);
    const html = wrap(
      <MaterialSectionView
        slots={slots}
        state={{ status: 'ready', project: [saved()], company: [] }}
        canEdit
        open
        tileForm={{ key: slots[0]!.key, mode: 'new' }}
      />,
    );
    expect(elements(html, 'inspector-material-new-tile-plank')).toHaveLength(slots.length);
    expect(textOf(elements(html, 'inspector-material-new-tile-plank')[0]!.inner)).toBe(
      'New tile or plank',
    );
    expect(elements(html, 'tile-plank-form')).toHaveLength(1);
    expect(elements(html, 'inspector-material-edit-tile-plank')).toHaveLength(0);
    // Without Edit model there is no form and no button.
    const read = wrap(
      <MaterialSectionView
        slots={slots}
        state={{ status: 'ready', project: [], company: [] }}
        canEdit={false}
        open
      />,
    );
    expect(elements(read, 'inspector-material-new-tile-plank')).toHaveLength(0);
  });
});
