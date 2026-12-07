// EZD-1613 (AC-EZD-1613-1 "Clicking a line highlights its objects on the plan"; S19 Controls, Permissions, States;
// vault/build/assumptions/EZD-1613.md Settled "Line click", "Unit cost and Cost columns", "States", "Source picker",
// "Wording for Josh"): the Takeoff screen's parts, drawn to markup (node environment), and their press handlers with
// a fake plan. Expected words are the Settled wording rows; numbers are the lines written here and the ACT fixture
// (packages/geometry/src/takeoff/fixtures/act.expected.json, 09i ACT rows).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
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

  it('Show on plan selects the objects and puts the plan in the table’s place; Back to takeoff brings it back', () => {
    const p = propsWith({});
    showOnPlan(p, LINES[2]!);
    expect(p.select).toHaveBeenCalledWith(['f1']);
    expect(p.showObject).toHaveBeenCalledWith('f1');
    expect(p.ui.get().planShown).toBe(true);
    const html = draw('table', p);
    expect(html).toContain('Back to takeoff');
    expect(html).not.toContain('data-testid="takeoff-line"');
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
