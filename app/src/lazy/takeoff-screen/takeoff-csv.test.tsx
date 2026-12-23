// EZD-1615 (AC-EZD-1615-1 "A user without the permission gets a CSV with no cost columns"; S19 Controls "Export CSV |
// Header or table | Material list CSV. | Export permission."; S19 Decision 4; vault/build/assumptions/EZD-1615.md
// Settled "Format", "Cost columns", "Wording for Josh"): the Takeoff table's Export CSV, drawn to markup (node
// environment), and the file it hands over with the screen's own messages. Expected words are the Settled wording rows
// and the EZD-1613 line labels; numbers are the lines written here.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { FeatureReady } from '../../editor/features/types';
import { MessagesProvider } from '../../lib/messages';
import { viewLinesOf, type TakeoffViewLine } from '../../lib/takeoff/takeoff-lines';
import { createTakeoffUi, type TakeoffUiState } from '../../lib/takeoff/takeoff-ui';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { lineLabel, type T } from './labels';
import { TakeoffTable, exportTakeoffCsv } from './TakeoffTable';
import type { TakeoffPartProps } from './use-takeoff-screen';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);
const en = catalogFor('office', 'en') as Record<string, unknown>;
// The screen's words, as the table's useT answers them (plain text and {count} plurals).
const t: T = (key, params = {}) => {
  const m = en[key];
  const text =
    typeof m === 'string'
      ? m
      : (m as Record<string, string>)[params.count === 1 ? 'one' : 'other']!;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
};

const ROOM = '00000000-0000-4000-8000-0000000000a1';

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
    sourceIds: [ROOM, 'l1'],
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

function propsWith(
  state: Partial<TakeoffUiState>,
  over: Partial<TakeoffPartProps> = {},
): TakeoffPartProps {
  const ui = createTakeoffUi();
  ui.update({ status: 'ready', lines: LINES, computedAt: '2026-12-07T15:42:00Z', ...state });
  const ready = {
    session: {
      store: { getState: () => ({ objects: new Map() }), subscribe: () => () => {} },
      defaults: { get: () => ({}), subscribe: () => () => {} },
      model: { project: { name: 'Smith Kitchen' } },
    },
    controllers: { selection: { select: vi.fn() }, plan: { handle: { showObject: vi.fn() } } },
  } as unknown as FeatureReady;
  return {
    ui,
    ready,
    projectId: '33333333-3333-4333-8333-333333333333',
    mayEdit: false,
    canSeeCosts: false,
    ...over,
  };
}

const draw = (p: TakeoffPartProps) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <TakeoffTable {...p} />
    </MessagesProvider>,
  );

const BUTTON = 'data-testid="takeoff-export-csv"';
// The Export CSV button's opening tag; null when there is none.
const buttonTag = (html: string) => /<button[^>]*data-testid="takeoff-export-csv"[^>]*>/.exec(html)?.[0] ?? null;

function exported(p: TakeoffPartProps, unitCostOf: (l: TakeoffViewLine) => number | null = () => null) {
  const save = vi.fn<(name: string, csv: string) => void>();
  exportTakeoffCsv(p, unitCostOf, t, save);
  expect(save).toHaveBeenCalledTimes(1);
  const [name, csv] = save.mock.calls[0]!;
  return { name, rows: csv.split('\r\n') };
}

describe('EZD-1615 Takeoff CSV', () => {
  it('Export CSV shows in the table head only with Export', () => {
    const html = draw(propsWith({}, { canExport: true }));
    expect(html).toContain(BUTTON);
    expect(html).toContain('Export CSV');
    expect(draw(propsWith({}))).not.toContain(BUTTON);
    expect(draw(propsWith({}, { canExport: false }))).not.toContain(BUTTON);
  });

  it('Export CSV is off while the takeoff is recomputing, failed or empty', () => {
    for (const state of [{ status: 'computing' }, { status: 'failed' }, { lines: [] }] as const) {
      expect(buttonTag(draw(propsWith(state, { canExport: true })))).toContain('disabled=""');
    }
    expect(buttonTag(draw(propsWith({}, { canExport: true })))).not.toContain('disabled');
  });

  it('AC-EZD-1615-1: a member without See company costs gets a CSV with no cost columns', () => {
    // The unit cost reader would answer a price; without the switch it is not used.
    const { rows } = exported(propsWith({}, { canExport: true }), () => 54.5);
    expect(rows[0]).toBe('Room,Trade,Item,Source,Qty,Unit,Waste %,Total,Order');
    expect(rows.join('\n')).not.toContain('Cost');
    expect(rows.join('\n')).not.toContain('54.5');
    expect(rows[1]).toBe('Kitchen,Tile,Floor tile,2 objects,118.6,SF,20,142.3,12 boxes');
    expect(rows[2]).toBe('Not in a room,Fixtures,Fixture · Sink,1 object,1,ea,,,');
  });

  it('with See company costs the CSV adds Unit cost and Cost', () => {
    const p = propsWith({}, { canExport: true, canSeeCosts: true });
    const { rows } = exported(p, (l) => (l.item === 'floor_tile' ? 54.5 : null));
    expect(rows[0]).toBe('Room,Trade,Item,Source,Qty,Unit,Waste %,Total,Order,Unit cost,Cost');
    // 12 boxes × $54.50 = $654.00.
    expect(rows[1]).toBe('Kitchen,Tile,Floor tile,2 objects,118.6,SF,20,142.3,12 boxes,54.50,654.00');
    expect(rows[2]).toBe('Not in a room,Fixtures,Fixture · Sink,1 object,1,ea,,,,,');
  });

  it('names the file "{project} takeoff {source label}.csv"', () => {
    expect(exported(propsWith({})).name).toBe('Smith Kitchen takeoff working copy.csv');
    const version = propsWith({ source: { kind: 'version', id: 'v2', label: 'Version 2' } });
    expect(exported(version).name).toBe('Smith Kitchen takeoff Version 2.csv');
  });

  it('EZD-3102: a backsplash line reads "Backsplash" alone; its wall id and face never show', () => {
    const [line] = viewLinesOf([
      {
        roomId: ROOM,
        roomName: 'Kitchen',
        trade: 'countertops',
        item: 'backsplash',
        key: '00000000-0000-4000-8000-000000000013:left',
        unit: 'SF',
        qty: 4.5,
        waste: null,
        total: 4.5,
        count: null,
        sourceIds: ['b'],
      },
    ]);
    expect(lineLabel(line!, t)).toBe('Backsplash');
  });
});
