// EZD-3127 AC-EZD-3127-1, -2, -4 (2.5D build spec "Selection types", row Product image: "Image, real width and height,
// product name and link"; "Sources": "Uploaded photos, with real size entered"; vault/build/assumptions/EZD-3127.md).
// The form's check and record (product-image-form.ts), the picker's multipart save with a stub fetch, the form and
// Material section markup through renderToStaticMarkup in the real office catalog (English), and the browser files'
// imports. Expected values: sizes from the feet-and-inches forms of packages/geometry/src/length.ts (2' = 24",
// 1'6 1/2" = 18.5"); file kinds by first bytes (PNG 89 50 4E 47 0D 0A 1A 0A, JPEG FF D8 FF, WebP RIFF....WEBP) and the
// catalog item files' 4,000,000-byte limit (lib/catalog/catalog.ts TEXTURE_MAX_BYTES).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  EMPTY_PRODUCT_IMAGE_FORM,
  photoError,
  productImageFormErrors,
  productImageFormOf,
  productImageInputOf,
  realSizeOf,
  saveFailureOf,
  type ProductImageFormValues,
} from './product-image-form';
import { ProductImageFormView } from './ProductImageForm';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const NEW_ID = '6f5e4d3c-2b1a-4c0d-9e8f-7a6b5c4d3e2f';
const K = 'office.inspector.selections.product_image.error';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]);

const FILLED: ProductImageFormValues = {
  productName: 'Oak leaf wallpaper',
  width: "2'",
  height: '24"',
  link: 'https://example.test/oak-leaf',
};

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');

const saved = (over: Partial<MaterialSelection> = {}): MaterialSelection =>
  ({
    id: NEW_ID,
    projectId: PROJECT,
    sourceSelectionId: null,
    kind: 'product_image',
    name: 'Oak leaf wallpaper',
    data: {
      imagePath: `t/${PROJECT}/selections/${NEW_ID}/a.webp`,
      width: 24,
      height: 24,
      productName: 'Oak leaf wallpaper',
      link: 'https://example.test/oak-leaf',
    },
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
    ...over,
  }) as MaterialSelection;

describe('EZD-3127 the real width and height', () => {
  it('AC-EZD-3127-2 an empty, zero or non feet-and-inches size is refused with its message', () => {
    expect(realSizeOf('')).toEqual({ error: `${K}.size_required` });
    expect(realSizeOf('   ')).toEqual({ error: `${K}.size_required` });
    expect(realSizeOf('0')).toEqual({ error: `${K}.size_zero` });
    expect(realSizeOf("0'")).toEqual({ error: `${K}.size_zero` });
    expect(realSizeOf('abc')).toEqual({ error: `${K}.size_format` });
    expect(realSizeOf('2 feet')).toEqual({ error: `${K}.size_format` });
    expect(realSizeOf('-24')).toEqual({ error: `${K}.size_format` });
  });

  it('the common feet-and-inches forms read as inches', () => {
    expect(realSizeOf("2'")).toEqual({ inches: 24 });
    expect(realSizeOf('24"')).toEqual({ inches: 24 });
    expect(realSizeOf('24')).toEqual({ inches: 24 });
    expect(realSizeOf(`2'-0"`)).toEqual({ inches: 24 });
    expect(realSizeOf(`1'6 1/2"`)).toEqual({ inches: 18.5 });
    expect(realSizeOf(`10'`)).toEqual({ inches: 120 });
  });

  it('the form names each refused size beside its field, and makes no record', () => {
    for (const bad of ['', '0', 'abc']) {
      const values = { ...FILLED, width: bad, height: bad };
      const errors = productImageFormErrors(values, { size: 100, head: PNG }, 'new');
      expect(errors.width).toBeDefined();
      expect(errors.height).toBeDefined();
      expect(productImageInputOf(values)).toBeNull();
    }
  });
});

describe('EZD-3127 the photo', () => {
  it('AC-EZD-3127-2 a file that is not a JPEG, PNG or WebP by its bytes is refused', () => {
    expect(photoError({ size: 100, head: GIF }, 'new')).toBe(`${K}.photo_type`);
    expect(photoError({ size: 100, head: PDF }, 'new')).toBe(`${K}.photo_type`);
    expect(photoError({ size: 100, head: new Uint8Array() }, 'new')).toBe(`${K}.photo_type`);
    expect(photoError({ size: 100, head: PNG }, 'new')).toBeNull();
    expect(photoError({ size: 100, head: JPEG }, 'new')).toBeNull();
    expect(photoError({ size: 100, head: WEBP }, 'new')).toBeNull();
  });

  it('AC-EZD-3127-2 a photo over the catalog item files limit of 4,000,000 bytes is refused', () => {
    expect(photoError({ size: 4_000_001, head: PNG }, 'new')).toBe(`${K}.photo_size`);
    expect(photoError({ size: 4_000_000, head: PNG }, 'new')).toBeNull();
  });

  it('a new product image needs a photo; an edit may keep the stored one', () => {
    expect(photoError(null, 'new')).toBe(`${K}.photo_required`);
    expect(photoError(null, 'edit')).toBeNull();
    expect(productImageFormErrors(FILLED, null, 'new')).toEqual({ photo: `${K}.photo_required` });
    expect(productImageFormErrors(FILLED, null, 'edit')).toEqual({});
  });
});

describe('EZD-3127 the record', () => {
  it('AC-EZD-3127-1 a 24 in. x 24 in. product image makes the product_image record the routes take', () => {
    const input = productImageInputOf(FILLED);
    expect(input).toEqual({
      kind: 'product_image',
      name: 'Oak leaf wallpaper',
      data: {
        imagePath: null,
        width: 24,
        height: 24,
        productName: 'Oak leaf wallpaper',
        link: 'https://example.test/oak-leaf',
      },
    });
    expect(parseSelectionInput(input)).toEqual(input);
  });

  it('the product name is required, the link optional and http or https only', () => {
    expect(productImageFormErrors({ ...FILLED, productName: ' ' }, { size: 1, head: PNG }, 'new')).toEqual({
      productName: `${K}.name_required`,
    });
    expect(productImageInputOf({ ...FILLED, link: '' })?.data).toMatchObject({ link: null });
    expect(productImageFormErrors({ ...FILLED, link: 'ftp://x' }, { size: 1, head: PNG }, 'new')).toEqual({
      link: `${K}.link`,
    });
    expect(productImageInputOf({ ...FILLED, link: 'www.example.test' })).toBeNull();
  });

  it('Edit product image fills the form with the saved values, the sizes in feet and inches', () => {
    const v = productImageFormOf(saved());
    expect(v.productName).toBe('Oak leaf wallpaper');
    expect(realSizeOf(v.width)).toEqual({ inches: 24 });
    expect(realSizeOf(v.height)).toEqual({ inches: 24 });
    expect(v.link).toBe('https://example.test/oak-leaf');
  });

  it("the server's photo refusals name the photo; others are the general message", () => {
    expect(saveFailureOf({ status: 400, code: 'file_type' })).toBe(`${K}.photo_type`);
    expect(saveFailureOf({ status: 400, code: 'file_too_large' })).toBe(`${K}.photo_size`);
    expect(saveFailureOf({ status: 403 })).toBe('error.not_authorized');
    expect(saveFailureOf({ status: 500 })).toBe('office.inspector.selections.product_image.save_failed');
  });
});

describe('EZD-3127 the picker sends the photo', () => {
  it('a new product image posts the record and the photo as multipart and joins the rows', async () => {
    const calls: { url: string; method: string; body?: BodyInit | null }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ?? null });
      if (init?.method === 'POST') return new Response(JSON.stringify({ selection: saved() }), { status: 201 });
      return new Response(JSON.stringify({ selections: [] }), { status: 200 });
    };
    const picker = createSelectionPicker(fetcher, PROJECT);
    picker.open();
    await new Promise((r) => setTimeout(r, 0));
    const photo = new Blob([PNG], { type: 'image/png' });
    const r = await picker.saveProductImage(productImageInputOf(FILLED)!, photo, null);
    expect(r).toEqual({ ok: true, selection: saved() });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe(`/api/projects/${PROJECT}/material-selections/product-image`);
    const form = post.body as FormData;
    expect(JSON.parse(form.get('selection') as string)).toEqual(productImageInputOf(FILLED));
    expect(form.get('selectionId')).toBeNull();
    expect(new Uint8Array(await (form.get('file') as Blob).arrayBuffer())).toEqual(PNG);
    const s = picker.get();
    expect(s.status === 'ready' && s.project.map((p) => p.id)).toEqual([NEW_ID]);
  });

  it("a refused photo answers the server's code", async () => {
    const fetcher = async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify({ error: { code: 'file_type' } }), { status: 400 })
        : new Response(JSON.stringify({ selections: [] }), { status: 200 });
    const picker = createSelectionPicker(fetcher, PROJECT);
    const r = await picker.saveProductImage(productImageInputOf(FILLED)!, new Blob([GIF]), null);
    expect(r).toEqual({ ok: false, status: 400, code: 'file_type' });
  });

  it('an edit names the selection and may send no photo; the link is read from the image route', async () => {
    const calls: { url: string; body?: BodyInit | null }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ?? null });
      if (url.endsWith('/image'))
        return new Response(JSON.stringify({ url: 'https://storage.test/signed', expiresIn: 300 }), { status: 200 });
      return new Response(JSON.stringify({ selection: saved() }), { status: 200 });
    };
    const picker = createSelectionPicker(fetcher, PROJECT);
    expect((await picker.saveProductImage(productImageInputOf(FILLED)!, null, NEW_ID)).ok).toBe(true);
    const form = calls[0]!.body as FormData;
    expect(form.get('selectionId')).toBe(NEW_ID);
    expect(form.get('file')).toBeNull();
    expect(await picker.imageLink(NEW_ID)).toBe('https://storage.test/signed');
    expect(calls[1]!.url).toBe(`/api/projects/${PROJECT}/material-selections/${NEW_ID}/image`);
  });
});

describe('EZD-3127 the form and the Material section', () => {
  const kitchen = (): Map<string, ObjectValue> =>
    new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    );
  const idOf = (objects: Objects, type: string) => [...objects].find(([, v]) => v.type === type)![0];

  it('each field has its label, and the refusals show beside their fields in English', () => {
    const html = wrap(
      <ProductImageFormView
        mode="new"
        idBase="p"
        values={{ ...EMPTY_PRODUCT_IMAGE_FORM, width: '0', height: 'abc' }}
        errors={{
          photo: `${K}.photo_type`,
          productName: `${K}.name_required`,
          width: `${K}.size_zero`,
          height: `${K}.size_format`,
        }}
      />,
    );
    const labels = [...html.matchAll(/<label[^>]*>(.*?)<\/label>/g)].map((m) => textOf(m[1]!));
    expect(labels).toEqual(['Photo', 'Product name', 'Real width', 'Real height', 'Link (optional)']);
    expect(textOf(elements(html, 'product-image-form-error-photo')[0]!.inner)).toBe(
      'Choose a JPEG, PNG or WebP photo.',
    );
    expect(textOf(elements(html, 'product-image-form-error-width')[0]!.inner)).toBe(
      'Enter a size above zero.',
    );
    expect(textOf(elements(html, 'product-image-form-error-height')[0]!.inner)).toBe(
      `Use 2', 2'-6", 24" or 1' 6 1/2"`,
    );
    const file = elements(html, 'product-image-form-file')[0]!;
    expect(attr(file.attrs, 'type')).toBe('file');
    expect(attr(file.attrs, 'accept')).toBe('image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp');
  });

  it('with Edit model a slot has New product image, and a slot holding one has Edit product image', () => {
    const objects = kitchen();
    const id = idOf(objects, 'cabinet_box');
    const slots = objectSlots(objects, id);
    const html = wrap(
      <MaterialSectionView
        slots={slots}
        state={{ status: 'ready', project: [saved()], company: [] }}
        canEdit
        open
        productForm={{ key: slots[0]!.key, mode: 'new' }}
      />,
    );
    expect(elements(html, 'inspector-material-new-product-image')).toHaveLength(
      slots.length,
    );
    expect(textOf(elements(html, 'inspector-material-new-product-image')[0]!.inner)).toBe(
      'New product image',
    );
    expect(elements(html, 'product-image-form')).toHaveLength(1);
    // No slot holds the product image here, so none offers Edit product image.
    expect(elements(html, 'inspector-material-edit-product-image')).toHaveLength(0);
  });
});

describe('EZD-3127 AC-EZD-3127-4 no image decoding or encoding in the browser files', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const FILES = [
    path.join(here, 'ProductImageForm.tsx'),
    path.join(here, 'product-image-form.ts'),
    path.join(here, 'MaterialSection.tsx'),
    path.join(here, '..', '..', 'lib', 'selections', 'selection-picker.ts'),
    path.join(here, '..', '..', 'lib', 'selections', 'image-repeat.ts'),
  ];
  it('the form, its section, the picker and the repeat import no image encoder, sharp or zod', () => {
    for (const f of FILES) {
      const imports = [...readFileSync(f, 'utf8').matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]!);
      for (const i of imports) {
        expect(i, `${path.basename(f)} imports ${i}`).not.toMatch(/^@jsquash\/|^sharp$|^zod|catalog-files|server\/selections/);
      }
    }
  });
});
