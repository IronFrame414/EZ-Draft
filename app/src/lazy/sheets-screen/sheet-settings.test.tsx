// EZD-2175 (S13 Controls "Sheet size toggle 24x36 / 11x17 | Inspector | Sets PDF sheet size. | Stamped permit sets
// export 24x36 (ARCH D); 11x17 is for client and field copies", "Title block readout | Inspector | 'Company standard';
// Edit link opens title block fields", "Rail: Symbol key ... sets placement for the set: On every sheet / On cover
// only"; S13 Decision 8; 09h Key "The user chooses per set whether the key goes on every sheet or on the cover only";
// 03d sheet_set "The permit set is always 24x36"; board S13Sheets inspector "Sheet size 24 × 36 / 11 × 17 | Title block
// Company standard | Key Every sheet / Cover only | Output"; AC-EZD-2175-1, -2): the Sheets inspector's Sheet size,
// Title block and Key rows, and a set's size change. Markup and store (node environment); app/e2e/sheet-settings.spec.ts
// presses them in the running app.
import { CURRENT_SCHEMA_VERSION, parseStoredObject } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outputChoice } from '../../components/shell/export-actions';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import sheetsSlice from '../../lib/messages/screens/sheets-screen.messages';
import { defaultSheetSet, sheetsForSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import type { SheetRenderer } from '../sheets';
import { SheetSettings } from './SheetSettings';
import { SheetsInspector } from './SheetsInspector';
import { SheetsStatusStart } from './SheetsStatus';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000002175';
const FLOOR = '11111111-1111-4111-8111-111111112175';
const sets = (): SheetSetSummary[] => [
  { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  { id: null, kind: 'client', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: sheetsForSet('client', []) },
];
const floor: ObjectValue = { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } };
const flush = () => new Promise((r) => setTimeout(r, 0));
let ids = 0;
const newId = () => `cccccccc-cccc-4ccc-8ccc-${String(++ids).padStart(12, '0')}`;

async function ready(answer: Record<string, unknown> = {}) {
  const store = createModelStore({ objects: new Map([[FLOOR, floor]]) });
  const render = vi.fn(async () => ({ markup: '', shown: [] }));
  const renderer: SheetRenderer = { render, dispose: vi.fn() };
  const fetchSets = async () => new Response(JSON.stringify({ sets: sets(), ...answer }), { status: 200 });
  const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer, newId });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  await flush();
  return { store, screen, render };
}

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
const sizeButton = (markup: string, size: string) =>
  new RegExp(`<button[^>]*data-size="${size}"[^>]*>[^<]*</button>`).exec(markup)?.[0] ?? '';
const keyButton = (markup: string, placement: string) =>
  new RegExp(`<button[^>]*data-placement="${placement}"[^>]*>[^<]*</button>`).exec(markup)?.[0] ?? '';
const isDisabled = (button: string) => /\sdisabled=""/.test(button);
const storedSet = (store: ReturnType<typeof createModelStore>, kind: 'permit' | 'client') =>
  [...store.getState().objects]
    .filter(([, v]) => v.type === 'sheet_set')
    .map(([id, v]) => parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }))
    .flatMap((r) => (r.ok && r.object.type === 'sheet_set' && r.object.data.kind === kind ? [r.object.data] : []));

describe('EZD-2175 AC-EZD-2175-1 AC-EZD-2175-2 the rows as board S13Sheets draws them', () => {
  afterEach(() => outputChoice.reset());

  it('the board text: Sheet size 24 × 36 / 11 × 17, Title block Company standard, Key Every sheet / Cover only', () => {
    expect(sheetsSlice['office.sheets.settings.size']).toBe('Sheet size');
    expect(sheetsSlice['office.sheets.settings.title_block']).toBe('Title block');
    expect(sheetsSlice['office.sheets.settings.title_block_value']).toBe('Company standard');
    expect(sheetsSlice['office.sheets.settings.key']).toBe('Key');
    expect(sheetsSlice['office.sheets.settings.key_every_sheet']).toBe('Every sheet');
    expect(sheetsSlice['office.sheets.settings.key_cover_only']).toBe('Cover only');
  });

  it('in the inspector, above Output and below the checklist: Sheet size, then Title block, then Key', async () => {
    const { screen } = await ready();
    outputChoice.setDefault(PROJECT, 'set');
    const out = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} canEdit />);
    const at = (s: string) => out.indexOf(s);
    expect(at('data-testid="sheets-settings"')).toBeGreaterThan(-1);
    expect(at('>Sheet size<')).toBeLessThan(at('>24 × 36<'));
    expect(at('>24 × 36<')).toBeLessThan(at('>11 × 17<'));
    expect(at('>11 × 17<')).toBeLessThan(at('>Title block<'));
    expect(at('>Title block<')).toBeLessThan(at('Company standard'));
    expect(at('Company standard')).toBeLessThan(at('>Key<'));
    expect(at('>Key<')).toBeLessThan(at('>Every sheet<'));
    expect(at('>Every sheet<')).toBeLessThan(at('>Cover only<'));
    expect(at('>Cover only<')).toBeLessThan(at('data-testid="sheets-output"'));
    expect(at('data-testid="sheets-checklist"') === -1 || at('data-testid="sheets-checklist"') < at('>Sheet size<')).toBe(true);
  });

  it('permit set: 24 × 36 is on; 11 × 17 is disabled with the reason (stamped permit sets are 24 × 36)', async () => {
    const { screen } = await ready();
    const out = html(<SheetSettings screen={screen} canEdit />);
    expect(sizeButton(out, '24x36')).toContain('aria-pressed="true"');
    expect(isDisabled(sizeButton(out, '24x36'))).toBe(false);
    const small = sizeButton(out, '11x17');
    expect(small).toContain('aria-pressed="false"');
    expect(isDisabled(small)).toBe(true);
    expect(small).toContain(`title="${sheetsSlice['office.sheets.settings.size_permit_only']}"`);
    // Screen readers read the reason too (the button is disabled, so its tooltip cannot be reached by keyboard).
    expect(small).toContain('aria-describedby="sheets-settings-size-reason"');
    expect(out).toMatch(/<span id="sheets-settings-size-reason" class="[^"]*srOnly[^"]*">Stamped permit sets/);
  });

  it('client set: 11 × 17 is on and 24 × 36 can be picked', async () => {
    const { screen } = await ready();
    screen.chooseSet('client');
    const out = html(<SheetSettings screen={screen} canEdit />);
    expect(sizeButton(out, '11x17')).toContain('aria-pressed="true"');
    expect(sizeButton(out, '24x36')).toContain('aria-pressed="false"');
    expect(isDisabled(sizeButton(out, '24x36'))).toBe(false);
    expect(isDisabled(sizeButton(out, '11x17'))).toBe(false);
  });

  it('Title block shows Edit (opening Settings > Title block) only for a member with the Title block permission', async () => {
    const yes = html(<SheetSettings screen={(await ready({ canEditTitleBlock: true })).screen} canEdit />);
    expect(yes).toContain('data-testid="sheets-title-block-edit"');
    expect(yes).toMatch(/aria-label="Edit title block"[^>]*>Edit</);
    const no = html(<SheetSettings screen={(await ready({ canEditTitleBlock: false })).screen} canEdit />);
    expect(no).toContain('Company standard');
    expect(no).not.toContain('sheets-title-block-edit');
  });

  it('Key shows the set placement: Every sheet on by default, Cover only once the rail menu wrote it', async () => {
    const { screen } = await ready();
    let out = html(<SheetSettings screen={screen} canEdit />);
    expect(keyButton(out, 'every_sheet')).toContain('aria-pressed="true"');
    expect(keyButton(out, 'cover_only')).toContain('aria-pressed="false"');
    // The rail's Symbol key menu and this row write the same store call.
    expect(screen.setKeyPlacement('cover_only')).toBe(true);
    out = html(<SheetSettings screen={screen} canEdit />);
    expect(keyButton(out, 'cover_only')).toContain('aria-pressed="true"');
    expect(keyButton(out, 'every_sheet')).toContain('aria-pressed="false"');
  });

  it('view only (no Edit model or no lock): the toggles show the set but are disabled; Edit follows its permission', async () => {
    const { screen } = await ready({ canEditTitleBlock: true });
    screen.chooseSet('client');
    const out = html(<SheetSettings screen={screen} canEdit={false} />);
    expect(isDisabled(sizeButton(out, '24x36'))).toBe(true);
    expect(isDisabled(sizeButton(out, '11x17'))).toBe(true);
    expect(sizeButton(out, '11x17')).toContain('aria-pressed="true"');
    expect(isDisabled(keyButton(out, 'every_sheet'))).toBe(true);
    expect(isDisabled(keyButton(out, 'cover_only'))).toBe(true);
    expect(out).toContain('sheets-title-block-edit');
  });

  it('draws nothing before the sets are loaded', () => {
    const screen = createSheetsScreen(PROJECT, vi.fn(async () => new Response('{}', { status: 404 })));
    expect(html(<SheetSettings screen={screen} canEdit />)).not.toContain('sheets-settings');
  });
});

describe('EZD-2175 AC-EZD-2175-1 AC-EZD-2175-2 a set size change', () => {
  it('client set 11 × 17 → 24 × 36: the set object holds the size, the set reads it, and the sheet is drawn on 24 × 36', async () => {
    const { screen, store, render } = await ready();
    screen.chooseSet('client');
    screen.open('R1.0');
    await flush();
    expect(screen.get().sets.find((s) => s.kind === 'client')?.size).toBe('11x17');
    expect(screen.setSheetSize('11x17')).toBe(false); // nothing to change
    expect(screen.setSheetSize('24x36')).toBe(true);
    // One client sheet_set object holds it (stored as a new object while the set was the default).
    const stored = storedSet(store, 'client');
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ kind: 'client', size: '24x36' });
    // The set, the status bar's Size and the toggle read the new size; the permit set keeps 24 × 36.
    expect(screen.get().sets.find((s) => s.kind === 'client')?.size).toBe('24x36');
    expect(screen.get().sets.find((s) => s.kind === 'permit')?.size).toBe('24x36');
    expect(html(<SheetsStatusStart screen={screen} />)).toContain('24 × 36');
    expect(sizeButton(html(<SheetSettings screen={screen} canEdit />), '24x36')).toContain('aria-pressed="true"');
    // The sheet is laid out again on the new paper.
    await flush();
    const calls = render.mock.calls as unknown as [{ size: string; sheet: string }][];
    expect(calls.at(-1)?.[0]).toMatchObject({ size: '24x36', sheet: 'R1.0' });
    // Back to 11 × 17.
    expect(screen.setSheetSize('11x17')).toBe(true);
    expect(screen.get().sets.find((s) => s.kind === 'client')?.size).toBe('11x17');
    expect(storedSet(store, 'client')[0]).toMatchObject({ size: '11x17' });
    await flush();
    expect((render.mock.calls as unknown as [{ size: string }][]).at(-1)?.[0]).toMatchObject({ size: '11x17' });
  });

  it('the permit set cannot be made 11 × 17 (03d: always 24 × 36); nothing is written', async () => {
    const { screen, store } = await ready();
    expect(screen.setSheetSize('11x17')).toBe(false);
    expect(screen.setSheetSize('24x36')).toBe(false); // already 24 × 36
    expect(storedSet(store, 'permit')).toHaveLength(0);
    expect(screen.get().sets.find((s) => s.kind === 'permit')?.size).toBe('24x36');
  });

  it('a size change keeps the set other fields (key placement)', async () => {
    const { screen, store } = await ready();
    screen.chooseSet('client');
    expect(screen.setKeyPlacement('cover_only')).toBe(true);
    expect(screen.setSheetSize('24x36')).toBe(true);
    expect(storedSet(store, 'client')[0]).toMatchObject({ size: '24x36', keyPlacement: 'cover_only' });
  });

  it('does nothing without a model that takes edits', async () => {
    const screen = createSheetsScreen(PROJECT, async () => new Response(JSON.stringify({ sets: sets() })), { newId });
    await screen.load();
    screen.chooseSet('client');
    expect(screen.setSheetSize('24x36')).toBe(false);
    expect(screen.get().sets.find((s) => s.kind === 'client')?.size).toBe('11x17');
  });
});
