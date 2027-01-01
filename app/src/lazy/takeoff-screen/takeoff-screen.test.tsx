// EZD-1613 (AC-EZD-1613-1 "Clicking a line highlights its objects on the plan"; S19 Controls, Permissions, States;
// vault/build/assumptions/EZD-1613.md Settled "Line click", "Unit cost and Cost columns", "States", "Source picker",
// "Wording for Josh"): the Takeoff screen's parts, drawn to markup (node environment), and their press handlers with
// a fake plan. Expected words are the Settled wording rows; numbers are the lines written here and the ACT fixture
// (packages/geometry/src/takeoff/fixtures/act.expected.json, 09i ACT rows).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { TAKEOFF_CODE_OBJECT_KEYS } from '@ezdraft/geometry/takeoff';
import type { FeatureReady } from '../../editor/features/types';
import type { Objects } from '../../editor/model/patches';
import { MessagesProvider } from '../../lib/messages';
import { viewLinesOf } from '../../lib/takeoff/takeoff-lines';
import { createTakeoffUi, type TakeoffUiState } from '../../lib/takeoff/takeoff-ui';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { runTakeoff, takeoffSettingsFrom } from '../../workers/takeoff-job';
import model from '../../../../packages/geometry/src/takeoff/fixtures/act.model.json';
import expected from '../../../../packages/geometry/src/takeoff/fixtures/act.expected.json';
import { takeoffCsvFile } from './labels';
import { TakeoffPanel } from './TakeoffPanel';
import { takeoffUiOf } from './TakeoffPart';
import { TakeoffTable, pressLine, showOnPlan } from './TakeoffTable';
import {
  TakeoffInspector,
  saveProjectWaste,
  tileLayoutOf,
  tilePatternChange,
} from './TakeoffInspector';
import { readStoredTakeoff, unitCostsOf, type TakeoffPartProps } from './use-takeoff-screen';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const PROJECT = '33333333-3333-4333-8333-333333333333';
const ROOM = '00000000-0000-4000-8000-0000000000a1';
const LAYOUT = '00000000-0000-4000-8000-0000000000b1';
const FLOOR = '00000000-0000-4000-8000-000000000001';

const LINES = viewLinesOf([
  {
    roomId: ROOM,
    roomName: 'Kitchen',
    trade: 'tile',
    item: 'floor_tile',
    unit: 'SF',
    qty: 118.6,
    waste: { material: 'tile', pct: 20 },
    total: 142.3,
    count: { unit: 'boxes', value: 12 },
    sourceIds: [ROOM, LAYOUT],
  },
  {
    roomId: ROOM,
    roomName: 'Kitchen',
    trade: 'drywall',
    item: 'drywall',
    unit: 'SF',
    qty: 312,
    waste: { material: 'drywall', pct: null },
    total: null,
    count: { unit: 'sheets', value: null },
    sourceIds: ['w1'],
  },
  {
    roomId: null,
    roomName: null,
    trade: 'fixtures',
    item: 'fixture',
    key: 'sink',
    unit: 'EA',
    qty: 1,
    waste: null,
    total: null,
    count: null,
    sourceIds: ['f1'],
  },
]);

const layoutObject = (pattern: string) => ({
  type: 'tile_layout',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { host: { kind: 'floor', roomId: ROOM }, start: { x: 0, y: 0 } },
    status: 'new',
    level: FLOOR,
    attributes: { pattern, tileWidth: 12, tileHeight: 24, joint: 0.125 },
  },
});

function fakeReady(objects: Objects = new Map(), defaults: Record<string, unknown> = {}) {
  const select = vi.fn();
  const showObject = vi.fn(() => true);
  const applyEdit = vi.fn();
  const ready = {
    session: {
      store: { getState: () => ({ objects }), subscribe: () => () => {}, applyEdit },
      defaults: { get: () => defaults, subscribe: () => () => {}, refresh: vi.fn(async () => {}) },
      model: { lockEpoch: 4 },
    },
    controllers: { selection: { select }, plan: { handle: { showObject } } },
  } as unknown as FeatureReady;
  return { ready, select, showObject, applyEdit };
}

function propsWith(
  state: Partial<TakeoffUiState>,
  over: Partial<TakeoffPartProps> = {},
): TakeoffPartProps & { select: ReturnType<typeof vi.fn>; showObject: ReturnType<typeof vi.fn> } {
  const ui = createTakeoffUi();
  ui.update({ status: 'ready', lines: LINES, computedAt: '2026-12-07T15:42:00Z', ...state });
  const objects: Objects = new Map([[LAYOUT, layoutObject('herringbone')]]);
  const { ready, select, showObject } = fakeReady(objects, { waste_tile: 20, pattern_herringbone: 20 });
  return { ui, ready, projectId: PROJECT, mayEdit: false, canSeeCosts: false, select, showObject, ...over };
}

const draw = (part: 'panel' | 'table' | 'inspector', p: TakeoffPartProps) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      {part === 'panel' ? (
        <TakeoffPanel {...p} />
      ) : part === 'inspector' ? (
        <TakeoffInspector {...p} />
      ) : (
        <TakeoffTable {...p} />
      )}
    </MessagesProvider>,
  );

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('EZD-1613 Takeoff screen', () => {
  it('AC-EZD-1613-1: pressing a line selects its source objects on the plan and shows the first', () => {
    const p = propsWith({});
    pressLine(p, LINES[0]!);
    expect(p.select).toHaveBeenCalledWith([ROOM, LAYOUT]);
    expect(p.showObject).toHaveBeenCalledWith(ROOM);
    expect(p.ui.get().lineId).toBe(LINES[0]!.id);
    // The pressed line is marked in the table and named in the inspector.
    const table = draw('table', p);
    expect(table).toMatch(/aria-selected="true"[^>]*data-line-id="[^"]*floor_tile/);
    expect(draw('inspector', p)).toContain('Floor tile');
  });

  // EZD-3068: Takeoff is a header tab whose screen hides the plan, so Show on plan chooses the Plan tab with the
  // selection; the Takeoff tab brings the table back.
  it('Show on plan selects the objects and chooses the Plan tab; the table still draws its lines', () => {
    const showPlan = vi.fn();
    const p = propsWith({}, { showPlan });
    showOnPlan(p, LINES[2]!);
    expect(p.select).toHaveBeenCalledWith(['f1']);
    expect(p.showObject).toHaveBeenCalledWith('f1');
    expect(showPlan).toHaveBeenCalledTimes(1);
    const html = draw('table', p);
    expect(html).not.toContain('Back to takeoff');
    expect(count(html, 'data-testid="takeoff-line"')).toBe(3);
  });

  it('draws the lines by room, then by trade, with the settled labels and units', () => {
    const p = propsWith({});
    const byRoom = draw('table', p);
    expect(count(byRoom, 'data-testid="takeoff-line"')).toBe(3);
    expect(byRoom).toContain('Floor tile');
    expect(byRoom).toContain('Fixture · Sink');
    expect(byRoom).toContain('Not in a room');
    expect(byRoom).toContain('12 boxes');
    expect(byRoom).toContain('142.3');
    // The drywall waste is not entered: "Set" in the Waste column and "Set in Defaults" in Order.
    expect(byRoom).toContain('Set in Defaults');
    expect(byRoom).toContain('3 lines');
    p.ui.update({ groupBy: 'trade' });
    const byTrade = draw('table', p);
    expect(count(byTrade, 'data-testid="takeoff-group"')).toBe(3);
  });

  it('without See company costs: no Unit cost or Cost column and no cost note', () => {
    const html = draw('table', propsWith({}));
    expect(html).not.toContain('Unit cost');
    expect(html).not.toContain('data-testid="takeoff-cost"');
    expect(html).not.toContain('See company costs');
  });

  it('with See company costs: both columns, "—" for a line with no unit cost, and the note', () => {
    const html = draw('table', propsWith({}, { canSeeCosts: true }));
    expect(html).toContain('Unit cost');
    expect(count(html, 'data-testid="takeoff-cost"')).toBe(3);
    expect(html).toContain('—');
    expect(html).toContain(
      'Cost columns show because you have See company costs. Without it, the table and CSV show quantities only.',
    );
  });

  it('states: empty model, recomputing, failed', () => {
    expect(draw('table', propsWith({ lines: [] }))).toContain(
      'No quantities yet. Draw rooms and finishes to see them here.',
    );
    expect(draw('table', propsWith({ status: 'computing' }))).toContain('Recomputing…');
    expect(draw('table', propsWith({ status: 'failed' }))).toContain('Couldn&#x27;t work out the takeoff.');
  });

  it('names the lines that differ from the newest snapshot', () => {
    const newest = { versionId: 'v3', label: 'Version 3', lines: LINES.slice(0, 2) };
    expect(draw('table', propsWith({ newest }))).toContain('1 line differs from Version 3');
    expect(draw('table', propsWith({ newest: { ...newest, lines: LINES } }))).not.toContain('differ');
  });

  it('the left panel: source picker, rooms, trades and the waste warning', () => {
    const p = propsWith({ snapshots: [{ id: 'v3', label: 'Version 3' }] });
    const html = draw('panel', p);
    expect(html).toContain('Working copy · live');
    expect(html).toContain('Version 3');
    expect(html).toContain('A snapshot is stored with every send.');
    expect(html).toContain('All rooms');
    expect(count(html, 'data-testid="takeoff-room"')).toBe(2);
    expect(count(html, 'data-testid="takeoff-trade"')).toBe(3);
    expect(html).toContain('1 material has no waste factor.');
    expect(html).toContain('href="/settings/defaults"');
    expect(draw('panel', propsWith({ snapshots: 'failed' }))).toContain('Snapshots need a connection.');
    expect(
      draw('panel', propsWith({ source: { kind: 'version', id: 'v3', label: 'Version 3' } })),
    ).toContain('Showing Version 3.');
  });

  it('the inspector: waste inputs off without the right to edit, on with it; the tile pattern of a tile line', () => {
    const p = propsWith({ lineId: LINES[0]!.id });
    const off = draw('inspector', p);
    expect(off).toMatch(/data-testid="takeoff-waste-tile"[^>]*disabled=""/);
    expect(off).toContain('value="20"');
    expect(off).toMatch(/data-testid="takeoff-pattern-herringbone"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-testid="takeoff-pattern-herringbone"/);
    expect(off).toContain('Show on plan');
    const on = draw('inspector', { ...p, mayEdit: true });
    expect(on).not.toMatch(/data-testid="takeoff-waste-tile"[^>]*disabled=""/);
  });

  it('a tile line names its tile layout; the pattern change is one valid model change', () => {
    const objects: Objects = new Map([[LAYOUT, layoutObject('straight')]]);
    expect(tileLayoutOf(LINES[0]!, objects)).toBe(LAYOUT);
    expect(tileLayoutOf(LINES[1]!, objects)).toBeNull();
    const change = tilePatternChange(objects, LAYOUT, 'herringbone');
    expect(change?.id).toBe(LAYOUT);
    expect((change?.value?.data.attributes as { pattern: string }).pattern).toBe('herringbone');
    expect(tilePatternChange(objects, LAYOUT, 'straight')).toBeNull();
  });

  it('a waste change is saved through Project settings with the lock epoch', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(await saveProjectWaste(PROJECT, 'waste_tile', 15, 4, fetchImpl)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/projects/${PROJECT}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaults: { waste_tile: 15 }, lockEpoch: 4 }),
    });
    const refused = vi.fn(async () => new Response('{}', { status: 409 }));
    expect(await saveProjectWaste(PROJECT, 'waste_tile', 15, 4, refused)).toBe(false);
  });

  it('reads a stored takeoff, or the newest, through the takeoff route', async () => {
    const body = { takeoff: { versionId: 'v3', computedAt: '2026-09-29T10:00:00Z', lines: [] } };
    const ok = vi.fn(async () => Response.json(body));
    expect(await readStoredTakeoff(PROJECT, 'v3', ok)).toEqual(body.takeoff);
    expect(ok).toHaveBeenCalledWith(`/api/projects/${PROJECT}/takeoff?version=v3`);
    const none = vi.fn(async () => Response.json({ takeoff: null }));
    expect(await readStoredTakeoff(PROJECT, null, none)).toBeNull();
    expect(none).toHaveBeenCalledWith(`/api/projects/${PROJECT}/takeoff`);
    expect(await readStoredTakeoff(PROJECT, 'v3', vi.fn(async () => new Response('', { status: 404 })))).toBe(
      'failed',
    );
  });

  it('unit costs: the project price snapshot first, else the catalog item', () => {
    const costs = unitCostsOf(
      { snapshots: [{ itemId: 'A', unitCost: 54.99 }] },
      { items: [{ id: 'a', unitCost: 60 }, { id: 'b', unitCost: 12 }, { id: 'c' }] },
    );
    expect([...costs]).toEqual([
      ['a', 54.99],
      ['b', 12],
    ]);
  });

  it('the working copy runs the same takeoff as the worker: the ACT fixture gives its expected lines', () => {
    const settings = takeoffSettingsFrom(
      (k) =>
        ({
          act_waste: expected.settings.actWaste,
          act_main_spacing: expected.settings.actMainSpacingIn,
          hanger_wire_spacing: expected.settings.hangerSpacingIn,
          act_min_border: expected.settings.actMinBorder,
        })[k],
    );
    const lines = viewLinesOf(runTakeoff({ objects: model.objects, settings }) as unknown[]);
    const tile = lines.find((l) => l.item === 'act_tile')!;
    expect(tile).toMatchObject({ qty: 18, total: 19, key: '2x4' });
    const p = propsWith({ lines });
    expect(draw('table', p)).toContain('ACT tile · 2x4');
  });

  it('one shared state per editor page', () => {
    const page = {} as Parameters<typeof takeoffUiOf>[0];
    expect(takeoffUiOf(page)).toBe(takeoffUiOf(page));
    expect(takeoffUiOf({} as typeof page)).not.toBe(takeoffUiOf(page));
  });
});

// EZD-2033 (AC-EZD-2033-3; Q-0912; vault/build/assumptions/EZD-2033.md wording rows): the phase 57 count lines show on
// the Takeoff screen and in the CSV with the other fixture lines, named in the screen's own words, and pressing one
// selects its objects on the plan (as AC-EZD-1613-1). Lines and labels are written here and in the wording rows.
describe('EZD-2033 phase 57 object lines on the Takeoff screen', () => {
  const BATH = '00000000-0000-4000-8000-0000000000c1';
  const HALL = '00000000-0000-4000-8000-0000000000c2';
  const ea = (roomId: string, roomName: string, item: string, key: string, ids: string[]) => ({
    roomId,
    roomName,
    trade: 'fixtures',
    item,
    key,
    unit: 'EA',
    qty: ids.length,
    waste: null,
    total: ids.length,
    count: null,
    sourceIds: ids,
  });
  const P57 = viewLinesOf([
    ea(BATH, 'Bath', 'fixture', 'floor_drain', ['d1', 'd2']),
    ea(BATH, 'Bath', 'code_object', 'skylight', ['s1']),
    ea(HALL, 'Hall', 'code_object', 'stair', ['st1', 'st2']),
  ]);

  it('every phase 57 line key has its words in the Takeoff screen’s messages', () => {
    for (const k of TAKEOFF_CODE_OBJECT_KEYS) {
      const text = messages[`office.takeoff.object.${k}`];
      expect(typeof text === 'string' && text.length > 0, k).toBe(true);
    }
    expect(messages['office.fixtures.kind.floor_drain']).toBe('Floor drain');
  });

  it('the table shows Stair, Skylight and Fixture · Floor drain under Fixtures with their counts', () => {
    const html = draw('table', propsWith({ lines: P57 }));
    expect(count(html, 'data-testid="takeoff-line"')).toBe(3);
    expect(html).toContain('<td>Stair</td>');
    expect(html).toContain('<td>Skylight</td>');
    expect(html).toContain('<td>Fixture · Floor drain</td>');
    expect(html).toContain('Fixtures');
  });

  it('pressing the Stair line selects both stairs on the plan', () => {
    const p = propsWith({ lines: P57 });
    pressLine(p, P57[2]!);
    expect(p.select).toHaveBeenCalledWith(['st1', 'st2']);
    expect(p.showObject).toHaveBeenCalledWith('st1');
    expect(draw('inspector', p)).toContain('Stair');
  });

  it('the CSV has the lines with the other fixture lines, in the table’s words', () => {
    const t = (key: string, params?: Readonly<Record<string, string | number>>) => {
      const m = messages[key];
      if (typeof m === 'string')
        return m.replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
      if (m !== undefined && typeof m === 'object' && params?.count !== undefined) {
        const forms = m as { one?: string; other: string };
        const f = params.count === 1 && forms.one !== undefined ? forms.one : forms.other;
        return f.replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
      }
      return key;
    };
    const { csv } = takeoffCsvFile(
      { lines: P57, source: { kind: 'live' }, projectName: 'Smith', costs: null },
      t as Parameters<typeof takeoffCsvFile>[1],
    );
    const rows = csv.split('\r\n');
    expect(rows.some((r) => r.startsWith('Bath,Fixtures,Fixture · Floor drain,') && r.includes(',2,ea,'))).toBe(true);
    expect(rows.some((r) => r.startsWith('Bath,Fixtures,Skylight,') && r.includes(',1,ea,'))).toBe(true);
    expect(rows.some((r) => r.startsWith('Hall,Fixtures,Stair,') && r.includes(',2,ea,'))).toBe(true);
  });
});

// EZD-673 (AC-EZD-673-4; Q-0791; vault/build/assumptions/EZD-673.md Settled wording "Takeoff line labels Microwave,
// Wall oven, EV charger, Disconnect"): the phase 58 kinds are fixture and device lines named in the screen's own words,
// in the table and the CSV, with their counts. Lines and labels are written here and in the Settled wording row.
describe('EZD-673 phase 58 kinds on the Takeoff screen', () => {
  const KITCHEN = '00000000-0000-4000-8000-0000000000d1';
  const GARAGE = '00000000-0000-4000-8000-0000000000d2';
  const ea = (roomId: string, roomName: string, trade: string, item: string, key: string, ids: string[]) => ({
    roomId,
    roomName,
    trade,
    item,
    key,
    unit: 'EA',
    qty: ids.length,
    waste: null,
    total: ids.length,
    count: null,
    sourceIds: ids,
  });
  const P58 = viewLinesOf([
    ea(KITCHEN, 'Kitchen', 'fixtures', 'fixture', 'microwave', ['m1']),
    ea(KITCHEN, 'Kitchen', 'fixtures', 'fixture', 'wall_oven', ['w1', 'w2']),
    ea(GARAGE, 'Garage', 'electrical', 'device', 'ev_charger', ['e1', 'e2']),
    ea(GARAGE, 'Garage', 'electrical', 'device', 'disconnect', ['d1']),
  ]);

  it('the screen’s messages hold Microwave, Wall oven, EV charger and Disconnect', () => {
    expect(messages['office.fixtures.kind.microwave']).toBe('Microwave');
    expect(messages['office.fixtures.kind.wall_oven']).toBe('Wall oven');
    expect(messages['office.fixtures.detail.ev_charger']).toBe('EV charger');
    expect(messages['office.fixtures.detail.disconnect']).toBe('Disconnect');
  });

  it('the table names each line by its kind with its count', () => {
    const html = draw('table', propsWith({ lines: P58 }));
    expect(count(html, 'data-testid="takeoff-line"')).toBe(4);
    expect(html).toContain('<td>Fixture · Microwave</td>');
    expect(html).toContain('<td>Fixture · Wall oven</td>');
    expect(html).toContain('<td>Device · EV charger</td>');
    expect(html).toContain('<td>Device · Disconnect</td>');
  });

  it('the CSV has the four lines in the table’s words with their counts', () => {
    const t = (key: string, params?: Readonly<Record<string, string | number>>) => {
      const m = messages[key];
      if (typeof m === 'string')
        return m.replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
      if (m !== undefined && typeof m === 'object' && params?.count !== undefined) {
        const forms = m as { one?: string; other: string };
        const f = params.count === 1 && forms.one !== undefined ? forms.one : forms.other;
        return f.replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
      }
      return key;
    };
    const { csv } = takeoffCsvFile(
      { lines: P58, source: { kind: 'live' }, projectName: 'Smith', costs: null },
      t as Parameters<typeof takeoffCsvFile>[1],
    );
    const rows = csv.split('\r\n');
    const has = (start: string, qty: number) =>
      rows.some((r) => r.startsWith(start) && r.includes(`,${qty},ea,`));
    expect(has('Kitchen,Fixtures,Fixture · Microwave,', 1)).toBe(true);
    expect(has('Kitchen,Fixtures,Fixture · Wall oven,', 2)).toBe(true);
    expect(has('Garage,Electrical,Device · EV charger,', 2)).toBe(true);
    expect(has('Garage,Electrical,Device · Disconnect,', 1)).toBe(true);
  });
});
