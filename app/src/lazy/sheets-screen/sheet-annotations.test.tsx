// EZD-704 (S13 Rail controls Select (V), Pan (H), Revision cloud, Keynote, Text (T), Callout, Check; S13 Permissions
// "Edit sheets (... clouds, keynotes, text, callouts ...): Edit model, plus edit lock"; S13 States "View-only:
// annotation tools disabled"; vault/build/assumptions/EZD-704.md Settled "Keynote (number + typed text, listed in the
// sheet's KEYNOTES block)", "Callout (... naming any sheet of the set)", "manual Revision cloud (the cloud shape
// only)"; AC-EZD-704-1 "A keynote placed on a sheet persists after reload"): placing a note is one change on the set's
// sheet_set model object, so a model loaded again from what was saved shows it.
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type SheetAnnotation } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcut-keys';
import { defaultSheetSet, sheetNotesColumn, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import type { SheetRenderer } from '../sheets';
import { SheetsCanvas } from './SheetsCanvas';
import { SheetRail, sheetRailTools } from './SheetRail';
import { PlaceForm, noteText } from './PlaceForm';
import { cloudPath, KEYNOTES_TITLE } from './SheetAnnotations';
import {
  changeAnnotations,
  cloudFromDrag,
  keynotesBlock,
  KEYNOTES_HEAD_IN,
  KEYNOTES_PAD_IN,
  KEYNOTES_ROW_IN,
  nextCalloutLabel,
  nextKeynoteNumber,
  paperPoint,
  sheetAnnotations,
} from './sheet-annotations';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const K1 = '55555555-5555-4555-8555-555555555551';
const K2 = '55555555-5555-4555-8555-555555555552';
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
const newId = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++ids).padStart(12, '0')}`;

function setup(objects: [string, ObjectValue][] = []) {
  const store = createModelStore({ objects: new Map([[FLOOR, floor], ...objects]) });
  const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
  const fetchSets = async () => new Response(JSON.stringify({ sets: [summary()] }), { status: 200 });
  const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer, newId });
  return { store, screen };
}

async function ready(objects: [string, ObjectValue][] = []) {
  const s = setup(objects);
  await s.screen.load();
  s.screen.setModel(s.store);
  s.screen.setShown(true);
  s.screen.open('A3.0');
  await flush();
  return s;
}

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const keynote = (id: string, number: number, sheet = 'A3.0', text = 'Undermount sink'): SheetAnnotation => ({
  id,
  sheet,
  kind: 'keynote',
  at: { x: 5, y: 5 },
  number,
  text,
});

describe('EZD-704 sheet notes: numbering and changes', () => {
  it('keynotes on a sheet are numbered 1, 2, 3 ... (board S13Sheets KEYNOTES); each sheet starts at 1', () => {
    expect(nextKeynoteNumber([], 'A3.0')).toBe(1);
    expect(nextKeynoteNumber([keynote(K1, 1)], 'A3.0')).toBe(2);
    expect(nextKeynoteNumber([keynote(K1, 1), keynote(K2, 2)], 'A3.0')).toBe(3);
    expect(nextKeynoteNumber([keynote(K1, 1), keynote(K2, 2)], 'A1.0')).toBe(1);
  });

  it('callouts pointing at one sheet are numbered 1, 2 ... on it, across the set', () => {
    const callout = (id: string, sheet: string, target: string, label: string): SheetAnnotation => ({
      id,
      sheet,
      kind: 'callout',
      at: { x: 1, y: 1 },
      callout: 'detail',
      label,
      target,
    });
    expect(nextCalloutLabel([], 'A5.0')).toBe('1');
    expect(nextCalloutLabel([callout(K1, 'A3.0', 'A5.0', '1'), callout(K2, 'A2.0', 'A5.0', '2')], 'A5.0')).toBe('3');
    expect(nextCalloutLabel([callout(K1, 'A3.0', 'A5.0', '1')], 'A4.0')).toBe('1');
  });

  it('add puts a note at the end; remove takes it out; a used id or keynote number changes nothing', () => {
    const one = changeAnnotations({}, { kind: 'add', annotation: keynote(K1, 1) });
    expect(one?.map((a) => a.id)).toEqual([K1]);
    expect(changeAnnotations({ annotations: one! }, { kind: 'add', annotation: keynote(K1, 2) })).toBeNull();
    expect(changeAnnotations({ annotations: one! }, { kind: 'add', annotation: keynote(K2, 1) })).toBeNull();
    expect(changeAnnotations({ annotations: one! }, { kind: 'remove', id: K1 })).toEqual([]);
    expect(changeAnnotations({ annotations: one! }, { kind: 'remove', id: K2 })).toBeNull();
    expect(sheetAnnotations({ annotations: [keynote(K1, 1), keynote(K2, 1, 'A1.0')] }, 'A1.0').map((a) => a.id)).toEqual([K2]);
  });

  it('a cloud dragged from corner to corner is the box between them; a drag under 1/4" places none', () => {
    expect(cloudFromDrag({ x: 3, y: 2 }, { x: 1, y: 4 })).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 4 },
      { x: 1, y: 4 },
    ]);
    expect(cloudFromDrag({ x: 1, y: 1 }, { x: 1.2, y: 3 })).toBeNull();
    // 3/8" scallops (EZD-232): a 3" x 2" box has 8 + 5 + 8 + 5 = 26 arcs.
    expect(cloudPath(cloudFromDrag({ x: 0, y: 0 }, { x: 3, y: 2 })!).match(/A /g)).toHaveLength(26);
  });

  it('a press is read in paper inches on a sheet fitted and centred in its box', () => {
    // 36" x 24" in a 720 x 480 px box: 20 px per inch, no letterbox.
    expect(paperPoint(100 + 60, 50 + 40, { left: 100, top: 50, width: 720, height: 480 }, '24x36')).toEqual({ x: 3, y: 2 });
    // In a 1000 x 480 px box the paper is still 720 px wide, centred: 140 px on each side.
    expect(paperPoint(100 + 140 + 60, 50 + 40, { left: 100, top: 50, width: 1000, height: 480 }, '24x36')).toEqual({ x: 3, y: 2 });
    expect(paperPoint(100 + 10, 50 + 40, { left: 100, top: 50, width: 1000, height: 480 }, '24x36')).toBeNull();
  });

  it('the KEYNOTES box sits at the foot of the notes column, a title line and a row per keynote', () => {
    const col = sheetNotesColumn('24x36');
    const box = keynotesBlock('24x36', 2)!;
    const h = KEYNOTES_HEAD_IN + 2 * KEYNOTES_ROW_IN + KEYNOTES_PAD_IN;
    expect(box.height).toBeCloseTo(h, 9);
    expect(box.x).toBe(col.x);
    expect(box.width).toBe(col.width);
    expect(box.y + box.height).toBeCloseTo(col.y + col.height, 9);
    expect(keynotesBlock('24x36', 0)).toBeNull();
  });

  it('a keynote is one line of printable text; a text note may run several lines', () => {
    expect(noteText('keynote', '  Undermount sink, new faucet. ')).toBe('Undermount sink, new faucet.');
    expect(noteText('keynote', '   ')).toBeNull();
    expect(noteText('keynote', 'sink ✓')).toBeNull();
    expect(noteText('text', 'OPEN TO\nFAMILY ROOM\n')).toBe('OPEN TO\nFAMILY ROOM');
    expect(noteText('text', '')).toBeNull();
  });
});

describe('EZD-704 placing notes on the Sheets screen', () => {
  it('EZD-704 AC-1 a keynote placed on A3.0 is stored on the set and is there when the model is loaded again', async () => {
    const { store, screen } = await ready();
    expect(screen.placeAnnotation({ kind: 'keynote', at: { x: 10, y: 8 }, text: 'Undermount sink, new faucet.' })).toBe(true);
    const sets = [...store.getState().objects].filter(([, v]) => v.type === 'sheet_set');
    expect(sets).toHaveLength(1);
    const [id, value] = sets[0]!;
    const parsed = parseStoredObject({ id, type: value.type, schema_version: value.schemaVersion, data: value.data });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.object.type !== 'sheet_set') return;
    expect(parsed.object.data.kind).toBe('permit');
    expect(parsed.object.data.annotations).toEqual([
      expect.objectContaining({ sheet: 'A3.0', kind: 'keynote', number: 1, text: 'Undermount sink, new faucet.', at: { x: 10, y: 8 } }),
    ]);

    // Loaded again from the saved objects (a reload): the keynote is on A3.0, numbered 1.
    const again = await ready([[id, value]]);
    expect(again.screen.get().annotations).toEqual([
      expect.objectContaining({ kind: 'keynote', number: 1, text: 'Undermount sink, new faucet.' }),
    ]);
    const markup = html(<SheetsCanvas screen={again.screen} canEdit />);
    expect(markup).toContain('data-testid="sheet-keynotes"');
    expect(markup).toContain(KEYNOTES_TITLE);
    expect(markup).toMatch(/data-testid="sheet-keynote-number"[^>]*>1</);
    expect(markup).toMatch(/data-testid="sheet-keynote-text"[^>]*>Undermount sink, new faucet\.</);
    expect(markup).toMatch(/data-testid="sheet-keynote-mark"[^>]*>1</);
  });

  it('a second keynote on the sheet is 2; one on another sheet is 1; notes show only on their sheet', async () => {
    const { screen } = await ready();
    screen.placeAnnotation({ kind: 'keynote', at: { x: 1, y: 1 }, text: 'One' });
    screen.placeAnnotation({ kind: 'keynote', at: { x: 2, y: 2 }, text: 'Two' });
    expect(screen.get().annotations.map((a) => (a.kind === 'keynote' ? a.number : null))).toEqual([1, 2]);
    screen.open('A2.0');
    await flush();
    expect(screen.get().annotations).toEqual([]);
    screen.placeAnnotation({ kind: 'keynote', at: { x: 1, y: 1 }, text: 'Demo note' });
    expect(screen.get().annotations.map((a) => (a.kind === 'keynote' ? a.number : null))).toEqual([1]);
  });

  it('text, a callout naming a sheet of the set, and a manual cloud are placed; a callout to no sheet is not', async () => {
    const { screen } = await ready();
    expect(screen.placeAnnotation({ kind: 'text', at: { x: 4, y: 4 }, text: 'OPEN TO FAMILY ROOM' })).toBe(true);
    expect(screen.placeAnnotation({ kind: 'callout', at: { x: 6, y: 6 }, callout: 'detail', target: 'A5.0' })).toBe(true);
    expect(screen.placeAnnotation({ kind: 'callout', at: { x: 6, y: 6 }, callout: 'section', target: 'Z9.9' })).toBe(false);
    const box = cloudFromDrag({ x: 1, y: 1 }, { x: 3, y: 2 })!;
    expect(screen.placeAnnotation({ kind: 'cloud', boundary: box })).toBe(true);
    expect(screen.get().annotations.map((a) => a.kind)).toEqual(['text', 'callout', 'cloud']);
    const callout = screen.get().annotations[1]!;
    expect(callout.kind === 'callout' && [callout.callout, callout.label, callout.target]).toEqual(['detail', '1', 'A5.0']);
    const markup = html(<SheetsCanvas screen={screen} canEdit />);
    expect(markup).toContain('OPEN TO FAMILY ROOM');
    expect(markup).toContain('data-callout="detail"');
    expect(markup).toContain('data-kind="cloud"');
  });

  it('a viewport edit on the set keeps its notes (every writer of the set keeps the fields it does not change)', async () => {
    const { screen } = await ready();
    screen.placeAnnotation({ kind: 'keynote', at: { x: 1, y: 1 }, text: 'One' });
    expect(screen.editViewport({ kind: 'update', index: 0, patch: { scale: '1/2' } })).toBe(true);
    expect(screen.get().viewports.map((v) => v.scale)).toEqual(['1/2']);
    expect(screen.get().annotations).toEqual([expect.objectContaining({ kind: 'keynote', number: 1, text: 'One' })]);
  });

  it('a note picked with Select can be removed; the pick is let go', async () => {
    const { screen } = await ready();
    screen.placeAnnotation({ kind: 'keynote', at: { x: 1, y: 1 }, text: 'One' });
    const id = screen.get().annotations[0]!.id;
    screen.selectAnnotation(id);
    expect(screen.get().selected).toBe(id);
    expect(screen.removeAnnotation(id)).toBe(true);
    expect(screen.get().annotations).toEqual([]);
    expect(screen.get().selected).toBeNull();
  });

  it('a read-only model (no edit) places nothing', async () => {
    const { screen, store } = await ready();
    screen.setModel({ getState: () => store.getState(), subscribe: store.subscribe });
    expect(screen.placeAnnotation({ kind: 'keynote', at: { x: 1, y: 1 }, text: 'One' })).toBe(false);
  });

  it('Select is the default tool; Pan moves the sheet and opening another sheet puts it back', async () => {
    const { screen } = await ready();
    expect(screen.get().tool).toBe('select');
    screen.setTool('pan');
    screen.setPan({ x: 40, y: -10 });
    expect(screen.get().pan).toEqual({ x: 40, y: -10 });
    screen.open('A2.0');
    expect(screen.get().pan).toEqual({ x: 0, y: 0 });
  });

  it('Check on the rail opens the code check results with a run; Review on the checklist without one', async () => {
    const { screen } = await ready();
    screen.openReview(true);
    expect(screen.get().review).toMatchObject({ run: true });
    screen.closeReview();
    expect(screen.get().review).toBeNull();
    screen.openReview(false);
    expect(screen.get().review).toMatchObject({ run: false });
  });
});

describe('EZD-704 the sheet rail', () => {
  it('lists Select, Pan, Revision cloud, Keynote, Text and Callout with the company keys V, H, Q, T, X', () => {
    const tools = sheetRailTools(DEFAULT_BINDINGS).flatMap((e) => (e.kind === 'tool' ? [[e.id, e.shortcut ?? null]] : []));
    expect(tools).toEqual([
      ['select', 'V'],
      ['pan', 'H'],
      ['viewport', 'Shift+V'], // EZD-2146 (Q-0932): Viewport, Title block and Symbol key as board S13Sheets draws them
      ['cloud', 'Q'],
      ['keynote', 'Shift+K'], // EZD-1708: every rail tool has a default key
      ['text', 'T'],
      ['callout', 'X'],
      ['title-block', 'Shift+I'],
      ['symbol-key', 'Shift+Y'],
    ]);
    // A key changed under Defaults shows on the rail.
    const moved = sheetRailTools({ ...DEFAULT_BINDINGS, text: 'Shift+T' });
    expect(moved.find((e) => e.kind === 'tool' && e.id === 'text')).toMatchObject({ shortcut: 'Shift+T' });
  });

  it('view only: the placing tools are paused, Select and Pan are not', async () => {
    const { screen } = await ready();
    const markup = html(<SheetRail screen={screen} canEdit={false} bindings={DEFAULT_BINDINGS} readCheck={async () => ({ ok: false, code: 'x' })} />);
    const disabled = (id: string) => new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*disabled`).test(markup);
    expect(disabled('keynote')).toBe(true);
    expect(disabled('text')).toBe(true);
    expect(disabled('cloud')).toBe(true);
    expect(disabled('callout')).toBe(true);
    expect(disabled('select')).toBe(false);
    expect(disabled('pan')).toBe(false);
    const editing = html(<SheetRail screen={screen} canEdit bindings={DEFAULT_BINDINGS} readCheck={async () => ({ ok: false, code: 'x' })} />);
    expect(/<button[^>]*data-rail-tool="keynote"[^>]*disabled/.test(editing)).toBe(false);
  });

  it('the Callout form offers every sheet of the set and points at A5.0 Details by default', () => {
    const sheets = defaultSheetSet([]);
    const markup = html(
      <PlaceForm
        request={{ kind: 'callout', at: { x: 1, y: 1 }, left: 0, top: 0 }}
        sheets={sheets}
        sheet="A3.0"
        onPlace={() => {}}
        onCancel={() => {}}
      />,
    );
    for (const s of sheets) expect(markup).toContain(`value="${s.number}"`);
    expect(markup).toMatch(/<option value="A5.0" selected="">/);
    expect(markup).toContain('Section');
    expect(markup).toContain('Elevation');
    expect(markup).toContain('Detail');
  });
});
