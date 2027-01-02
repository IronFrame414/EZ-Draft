// EZD-728 AC-EZD-728-1 "Adding a sheet to the set adds it to the index on A-0" (09h Sheet set rules "A-0 Cover +
// index + key"; phase-07 EZD-728: project block, sheet index from the set, scope of work, general notes and the
// profile's required notes (EZD-714), the key when placement is cover only). Expected sheets and order: 09h and S13
// Decision 1 with Q-0779 (EZD-3090a: the RCP sheet A-6 is gone); titles are
// the S13 sheet list. Board S13Sheets stacks the symbol key over GENERAL NOTES in the notes column.
import { CURRENT_SCHEMA_VERSION, type KeyPlacement, type ModelObject } from '@ezdraft/geometry';
import { chain, roomObj, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import {
  defaultSheetSet,
  sheetFrame,
  sheetNotesColumn,
  type SetNotes,
  type Sheet,
  type SheetSetSummary,
} from '../../lib/sheets/sheet-set';
import type { ProjectTitleBlock } from '../../lib/title-block/sheet-title-block';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import type { SheetRenderer } from '../sheets';
import { coverIndex, coverLayout, parseSetNotes, wrapText } from './cover-sheet';
import { SheetsCanvas } from './SheetsCanvas';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const FLOOR = '11111111-1111-4111-8111-111111111111';
const OUTLET = '00000000-0000-4000-8000-0000000000a1';

const TB: ProjectTitleBlock = {
  company: null,
  companyName: 'Worth Properties',
  licenseNo: 'CGC1541042',
  projectName: 'Hendricks kitchen',
  address: '336 Golfview Rd',
  codeEdition: 'FBC 9th ed. · NEC 2023',
  scopeOfWork: 'Kitchen remodel: new cabinets, counters and lighting',
  owner: 'Hendricks',
  parcel: '00-43-44-21-01-000-0010',
  drawn: 'JB',
};

const NOTES: SetNotes = {
  general: [
    { id: 'g1', text: 'Verify all dimensions in field before ordering cabinets.', group: 'general' },
    { id: 'g2', text: 'Protect existing finishes to remain.', group: 'general' },
  ],
  required: [{ id: 'r1', text: 'Smoke alarms per FBC R314.', group: 'code' }],
};

const setOf = (sheets: Sheet[], keyPlacement: KeyPlacement = 'every_sheet'): SheetSetSummary[] => [
  { id: null, kind: 'permit', size: '24x36', keyPlacement, lastIssuedVersionId: null, sheets },
];

const floor: ObjectValue = { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } };
const outlet: ObjectValue = {
  type: 'device',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { geometry: { point: { x: 0, y: 0 } }, status: 'new', level: FLOOR, attributes: { kind: 'receptacle_duplex' } },
};

const flush = () => new Promise((r) => setTimeout(r, 0));

// The project's answers: the sets (changeable between loads) and the notes.
function project(sets: { now: SheetSetSummary[] }, notes: unknown = NOTES, notesStatus = 200) {
  return vi.fn(async (url: string) =>
    url.endsWith('/sheet-sets')
      ? new Response(JSON.stringify({ sets: sets.now, titleBlock: TB }), { status: 200 })
      : url.endsWith('/notes')
        ? new Response(JSON.stringify(notes), { status: notesStatus })
        : new Response('{}', { status: 404 }),
  );
}

async function shown(fetchFn: ReturnType<typeof project>) {
  const store = createModelStore({ objects: new Map([[FLOOR, floor], [OUTLET, outlet]]) });
  const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
  const screen = createSheetsScreen(PROJECT, fetchFn, { loadRenderer: async () => renderer });
  await screen.load();
  screen.setModel(store);
  screen.setShown(true);
  await flush();
  return { screen, renderer };
}

const html = (screen: ReturnType<typeof createSheetsScreen>) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <SheetsCanvas screen={screen} />
    </MessagesProvider>,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const rows = (h: string, block: string) => elements(h, `cover-${block}-row`).map((e) => textOf(e.inner));
const leads = (h: string) => elements(h, 'cover-index-row').map((e) => attr(e.attrs, 'data-lead'));

const NO_RCP = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];

describe('EZD-728 cover sheet A-0', () => {
  it('AC-EZD-728-1 adding a sheet to the set adds it to the index on A-0', async () => {
    const sets = { now: setOf(defaultSheetSet([])) };
    const { screen } = await shown(project(sets));
    expect(screen.get().open).toBe('A-0');
    const before = html(screen);
    expect(elements(before, 'cover-index')).toHaveLength(1);
    expect(leads(before)).toEqual(NO_RCP);
    expect(rows(before, 'index')).not.toContain('A-6RCP');

    // EZD-3090a: the RCP sheet the Reflected ceiling plan box added is gone, so a sheet the set gains stands in for it
    // (test data, not a spec sheet); the screen reloads the set.
    const base = defaultSheetSet([]);
    const added: Sheet = { number: 'A-7', title: 'Added sheet', group: 'architectural', viewports: [] };
    sets.now = setOf([...base.slice(0, 5), added, ...base.slice(5)]);
    await screen.load();
    const after = html(screen);
    expect(leads(after)).toEqual(['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'A-7', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1']);
    expect(rows(after, 'index')[5]).toBe('A-7Added sheet');
    expect(rows(after, 'index')[0]).toBe('A-0Cover');
  });

  it('AC-EZD-728-1 any sheet added to the set is a row of the index, in set order', () => {
    const added: Sheet = { number: 'A-1.1', title: 'Existing layout · Second floor', group: 'architectural', viewports: [] };
    const sheets = [...defaultSheetSet([]).slice(0, 2), added, ...defaultSheetSet([]).slice(2)];
    expect(coverIndex(sheets).map((s) => s.number)).toEqual([
      'A-0', 'A-1', 'A-1.1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1',
    ]);
    const layout = coverLayout({ size: '24x36', sheets, titleBlock: null, notes: null, keyHeight: null });
    const index = layout.blocks.find((b) => b.id === 'index')!;
    expect(index.title).toBe('SHEET INDEX');
    expect(index.rows.map((r) => r.lead)).toContain('A-1.1');
    expect(index.rows[2]!.lines).toEqual(['Existing layout · Second floor']);
  });

  it('prints the project block, scope of work, general notes and the profile required notes', async () => {
    const { screen, renderer } = await shown(project({ now: setOf(defaultSheetSet([])) }));
    const h = html(screen);
    expect(textOf(elements(h, 'cover-sheet')[0]!.inner)).toContain('Hendricks kitchen');
    expect(rows(h, 'project')).toEqual([
      '336 Golfview Rd',
      'OWNER: Hendricks',
      'PARCEL: 00-43-44-21-01-000-0010',
      'CODE: FBC 9th ed. · NEC 2023',
    ]);
    expect(textOf(elements(h, 'cover-scope')[0]!.inner)).toBe(
      'SCOPE OF WORKKitchen remodel: new cabinets, counters and lighting',
    );
    expect(rows(h, 'general')).toEqual([
      '1.Verify all dimensions in field before ordering cabinets.',
      '2.Protect existing finishes to remain.',
    ]);
    expect(rows(h, 'required')).toEqual(['1.Smoke alarms per FBC R314.']);
    // The cover is drawn in the page, not by the plan renderer.
    expect(renderer.render).not.toHaveBeenCalled();
    expect(h).not.toContain('sheet-drawing');
    // Other sheets have no cover.
    screen.open('A-2');
    expect(html(screen)).not.toContain('cover-sheet');
  });

  it('carries the set key when the placement is cover only, with the notes under it', async () => {
    const every = await shown(project({ now: setOf(defaultSheetSet([]), 'every_sheet') }));
    expect(elements(html(every.screen), 'symbol-key')).toHaveLength(0);

    const cover = await shown(project({ now: setOf(defaultSheetSet([]), 'cover_only') }));
    const h = html(cover.screen);
    const key = elements(h, 'symbol-key');
    expect(key).toHaveLength(1);
    expect(attr(key[0]!.attrs, 'data-scope')).toBe('set');
    expect(rows(h, 'general')).toHaveLength(2);

    // Layout: the notes start one margin under the key, at the top of the column without one.
    const col = sheetNotesColumn('24x36');
    const { margin } = sheetFrame('24x36');
    const at = (keyHeight: number | null) =>
      coverLayout({ size: '24x36', sheets: [], titleBlock: null, notes: NOTES, keyHeight }).blocks.find(
        (b) => b.id === 'general',
      )!;
    expect(at(null).y).toBeCloseTo(col.y);
    expect(at(2).y).toBeCloseTo(col.y + 2 + margin);
    expect(at(2).x).toBeCloseTo(col.x);
    const general = at(null);
    const required = coverLayout({ size: '24x36', sheets: [], titleBlock: null, notes: NOTES, keyHeight: null })
      .blocks.find((b) => b.id === 'required')!;
    expect(required.y).toBeCloseTo(general.y + general.height + margin);
  });

  it('a failed notes answer leaves the cover without notes and the screen ready', async () => {
    const { screen } = await shown(project({ now: setOf(defaultSheetSet([])) }, { error: {} }, 500));
    expect(screen.get().load).toBe('ready');
    expect(screen.get().notes).toBeNull();
    const h = html(screen);
    expect(elements(h, 'cover-general')).toHaveLength(0);
    expect(leads(h)).toEqual(NO_RCP);
    expect(parseSetNotes({ sets: [] })).toBeNull();
    expect(parseSetNotes(NOTES)).toEqual(NOTES);
  });

  it('wraps note text by words to the column', () => {
    expect(wrapText('Verify all dimensions in field', 12)).toEqual(['Verify all', 'dimensions', 'in field']);
    expect(wrapText('  ', 12)).toEqual([]);
    expect(wrapText('Supercalifragilistic word', 5)).toEqual(['Supercalifragilistic', 'word']);
  });
});

// EZD-619 (Q-0787; AC-EZD-619-1, -2; vault/build/assumptions/EZD-619.md Settled rows 1 and 3): the work-area plan on
// A0.0. Room A 240" x 252" = 420 SF with a New wall (the work area, EZD-620), room B 360" x 552" = 1,380 SF:
// 420 of 1,800 SF = 23.3 %, Level 2.
describe('EZD-619 work-area plan on the cover sheet', () => {
  const rect = (w: number, d: number, x = 0, y = 0) => [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + d },
    { x, y: y + d },
  ];
  const value = (o: ModelObject): [string, ObjectValue] => [
    o.id,
    { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data } as ObjectValue,
  ];
  const model = (wall1: string) => {
    const walls = chain(1, rect(240, 252), 'right').map((w) => ({
      ...w,
      data: { ...w.data, status: w.id === uid(1) ? wall1 : 'existing' },
    })) as ModelObject[];
    return new Map<string, ObjectValue>([
      [FLOOR, floor],
      ...walls.map(value),
      value(roomObj(uid(100), rect(240, 252), 'Kitchen', FLOOR) as ModelObject),
      value(roomObj(uid(101), rect(360, 552, 600, 0), 'Living', FLOOR) as ModelObject),
    ]);
  };
  async function coverOf(wall1: string) {
    const store = createModelStore({ objects: model(wall1) });
    const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
    const screen = createSheetsScreen(PROJECT, project({ now: setOf(defaultSheetSet([])) }), {
      loadRenderer: async () => renderer,
    });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    await flush();
    return screen;
  }

  it('AC-EZD-619-1 A-0 prints a "Work area plan" block with the work-area room hatched and the note', async () => {
    const screen = await coverOf('new');
    expect(screen.get().open).toBe('A-0');
    const h = html(screen);
    expect(elements(h, 'cover-work-area')).toHaveLength(1);
    expect(textOf(elements(h, 'cover-work-area-title')[0].inner)).toBe('Work area plan');
    expect(textOf(elements(h, 'cover-work-area-nts')[0].inner)).toBe('NTS');
    expect(textOf(elements(h, 'cover-work-area-note')[0].inner)).toBe(
      'Work area 420 SF of 1,800 SF (23.3%) · Alteration level 2',
    );
    expect(textOf(elements(h, 'cover-work-area-legend')[0].inner)).toBe('Hatched: work area');
    expect(textOf(elements(h, 'cover-work-area-floor-name')[0].inner)).toBe('Floor 1');
    const rooms = elements(h, 'cover-work-area-room');
    expect(rooms.map((r) => [attr(r.attrs, 'data-room'), attr(r.attrs, 'data-work')])).toEqual([
      [uid(100), 'true'],
      [uid(101), 'false'],
    ]);
    // The hatch lines are drawn in the work-area room only.
    expect(rooms[0].inner).toContain('data-testid="cover-work-area-hatch"');
    expect(rooms[1].inner).not.toContain('cover-work-area-hatch');
  });

  it('AC-EZD-619-2 a project with no New or Demo wall, door or window prints no work-area block', async () => {
    const screen = await coverOf('existing');
    const h = html(screen);
    expect(elements(h, 'cover-sheet')).toHaveLength(1);
    expect(elements(h, 'cover-work-area')).toHaveLength(0);
    expect(screen.get().workArea).toBeNull();
  });
});
