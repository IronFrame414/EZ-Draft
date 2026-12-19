// EZD-2146 (Q-0932; S13 Controls "Rail: Viewport | Add or edit a viewport", "Rail: Title block | Opens title block
// fields", "Rail: Symbol key | Places the auto key and sets placement for the set: On every sheet / On cover only";
// S13 Decision 8; S13 Permissions "Edit sheets (viewports ...): Edit model, plus edit lock", "Title block company
// fields"; board S13Sheets rail: Select (V) arrow_selector_tool, Pan (H) | Viewport crop_free, Revision cloud, Keynote,
// Text (T), Callout | Title block view_sidebar, Symbol key key; AC-EZD-2146-1, -2, -3): the three rail buttons.
// Markup and store only (node environment); app/e2e/sheet-rail-buttons.spec.ts presses them in the running app.
import { CURRENT_SCHEMA_VERSION, parseStoredObject } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS, commandForKey } from '../../lib/defaults/shortcut-keys';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import type { SheetRenderer } from '../sheets';
import {
  SheetRail,
  SYMBOL_KEY_ID,
  TITLE_BLOCK_HREF,
  TITLE_BLOCK_ID,
  VIEWPORT_ID,
  sheetRailPaused,
  sheetRailTools,
} from './SheetRail';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const summary = (): SheetSetSummary => ({
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
});
const floor: ObjectValue = { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } };
const flush = () => new Promise((r) => setTimeout(r, 0));
let ids = 0;
const newId = () => `bbbbbbbb-bbbb-4bbb-8bbb-${String(++ids).padStart(12, '0')}`;

async function ready(answer: Record<string, unknown> = {}) {
  const store = createModelStore({ objects: new Map([[FLOOR, floor]]) });
  const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
  const fetchSets = async () => new Response(JSON.stringify({ sets: [summary()], ...answer }), { status: 200 });
  const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer, newId });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  screen.open('A3.0');
  await flush();
  return { store, screen };
}

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );
const noCheck = async () => ({ ok: false as const, code: 'x' });
const button = (markup: string, id: string) =>
  new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>.*?</button>`).exec(markup)?.[0] ?? '';
const disabled = (markup: string, id: string) => /\sdisabled=""/.test(button(markup, id).replace(/>.*$/, '>'));

describe('EZD-2146 the sheet rail draws Viewport, Title block and Symbol key as board S13Sheets', () => {
  it('in the board order, with a separator before Viewport and before Title block, and the board icons', () => {
    const entries = sheetRailTools(DEFAULT_BINDINGS).map((e) => (e.kind === 'tool' ? e.id : '|'));
    expect(entries).toEqual([
      'select',
      'pan',
      '|',
      'viewport',
      'cloud',
      'keynote',
      'text',
      'callout',
      '|',
      'title-block',
      'symbol-key',
    ]);
    const icon = (id: string) => sheetRailTools(DEFAULT_BINDINGS).find((e) => e.kind === 'tool' && e.id === id);
    expect(icon(VIEWPORT_ID)).toMatchObject({ icon: 'crop_free' });
    expect(icon(TITLE_BLOCK_ID)).toMatchObject({ icon: 'view_sidebar' });
    expect(icon(SYMBOL_KEY_ID)).toMatchObject({ icon: 'key' });
  });

  it('the rendered rail names them Viewport, Title block and Symbol key and draws their icons', async () => {
    const { screen } = await ready({ canEditTitleBlock: true });
    const markup = html(<SheetRail screen={screen} canEdit bindings={DEFAULT_BINDINGS} readCheck={noCheck} />);
    expect(button(markup, 'viewport')).toContain('aria-label="Viewport"');
    expect(button(markup, 'viewport')).toContain('#ez-icon-crop_free');
    expect(button(markup, 'title-block')).toContain('aria-label="Title block"');
    expect(button(markup, 'title-block')).toContain('#ez-icon-view_sidebar');
    expect(button(markup, 'symbol-key')).toContain('aria-label="Symbol key"');
    expect(button(markup, 'symbol-key')).toContain('#ez-icon-key');
    expect(disabled(markup, 'viewport')).toBe(false);
    expect(disabled(markup, 'title-block')).toBe(false);
    expect(disabled(markup, 'symbol-key')).toBe(false);
  });

  it('AC-EZD-2171-2: Symbol key is a menu button, closed at first; the other rail buttons are not', async () => {
    const { screen } = await ready({ canEditTitleBlock: true });
    const markup = html(<SheetRail screen={screen} canEdit bindings={DEFAULT_BINDINGS} readCheck={noCheck} />);
    const open = (id: string) => button(markup, id).replace(/>.*$/, '>');
    expect(open('symbol-key')).toContain('aria-haspopup="menu"');
    expect(open('symbol-key')).toContain('aria-expanded="false"');
    for (const id of ['select', 'viewport', 'title-block', 'text']) {
      expect(open(id)).not.toContain('aria-haspopup');
      expect(open(id)).not.toContain('aria-expanded');
    }
  });

  it('Title block is disabled with the reason for a member without the Title block permission', async () => {
    const { screen } = await ready({ canEditTitleBlock: false });
    expect(screen.get().canEditTitleBlock).toBe(false);
    const markup = html(<SheetRail screen={screen} canEdit bindings={DEFAULT_BINDINGS} readCheck={noCheck} />);
    expect(disabled(markup, 'title-block')).toBe(true);
    expect(button(markup, 'title-block')).toContain('aria-label="Title block. Needs the Title block permission."');
    // An answer without the field (an older server) reads as no permission.
    expect((await ready()).screen.get().canEditTitleBlock).toBe(false);
    expect((await ready({ canEditTitleBlock: true })).screen.get().canEditTitleBlock).toBe(true);
  });

  it('view only: Viewport and Symbol key are paused as the placing tools; Title block follows its permission alone', async () => {
    expect(sheetRailPaused(true, true)).toBeUndefined();
    expect(sheetRailPaused(true, false)).toEqual(['title-block']);
    expect(sheetRailPaused(false, true)).toEqual(['cloud', 'keynote', 'text', 'callout', 'viewport', 'symbol-key']);
    const { screen } = await ready({ canEditTitleBlock: true });
    const markup = html(<SheetRail screen={screen} canEdit={false} bindings={DEFAULT_BINDINGS} readCheck={noCheck} />);
    expect(disabled(markup, 'viewport')).toBe(true);
    expect(disabled(markup, 'symbol-key')).toBe(true);
    expect(disabled(markup, 'title-block')).toBe(false);
    expect(disabled(markup, 'select')).toBe(false);
  });

  it('Title block opens Settings > Title block, where the title block fields are edited', () => {
    expect(TITLE_BLOCK_HREF).toBe('/settings/title-block');
  });
});

describe('EZD-2146 the rail buttons reuse the existing actions', () => {
  it('AC-EZD-2146-2 Symbol key writes the set placement the sheet key follows (sheet-key.ts livePlacement): On cover only, then On every sheet', async () => {
    const { screen, store } = await ready();
    expect(screen.keyPlacement()).toBe('every_sheet');
    expect(screen.setKeyPlacement('every_sheet')).toBe(false); // nothing to change
    expect(screen.setKeyPlacement('cover_only')).toBe(true);
    expect(screen.keyPlacement()).toBe('cover_only');
    // One sheet_set object of the permit kind holds it (stored as a new object while the set was the default).
    const sets = [...store.getState().objects].filter(([, v]) => v.type === 'sheet_set');
    expect(sets).toHaveLength(1);
    const [id, v] = sets[0]!;
    const parsed = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    expect(parsed.ok && parsed.object.type === 'sheet_set' && parsed.object.data).toMatchObject({
      kind: 'permit',
      keyPlacement: 'cover_only',
    });
    expect(screen.setKeyPlacement('every_sheet')).toBe(true);
    expect(screen.keyPlacement()).toBe('every_sheet');
    expect([...store.getState().objects].filter(([, o]) => o.type === 'sheet_set')).toHaveLength(1);
  });

  it('Symbol key does nothing without a model that takes edits', async () => {
    const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
    const screen = createSheetsScreen(PROJECT, async () => new Response(JSON.stringify({ sets: [summary()] })), {
      loadRenderer: async () => renderer,
      newId,
    });
    await screen.load();
    expect(screen.setKeyPlacement('cover_only')).toBe(false);
    expect(screen.keyPlacement()).toBe('every_sheet');
  });

  it('AC-EZD-2146-2 Viewport starts the viewport tool: each press is counted for the left panel', async () => {
    const { screen } = await ready();
    expect(screen.get().viewportCalls).toBe(0);
    screen.startViewportTool();
    screen.startViewportTool();
    expect(screen.get().viewportCalls).toBe(2);
    // The tool on the rail is not changed by it.
    expect(screen.get().tool).toBe('select');
  });

  it('AC-EZD-2146-3 the company keys Shift+V, Shift+I and Shift+Y run Viewport, Title block and Symbol key; V, H, T keep their tools', () => {
    const key = (k: string, shift = false) =>
      commandForKey(DEFAULT_BINDINGS, { key: k, shiftKey: shift, ctrlKey: false, metaKey: false, altKey: false });
    expect(key('V', true)).toBe('viewport');
    expect(key('I', true)).toBe('title-block');
    expect(key('Y', true)).toBe('symbol-key');
    expect(key('v')).toBe('select');
    expect(key('h')).toBe('pan');
    expect(key('t')).toBe('text');
  });
});
