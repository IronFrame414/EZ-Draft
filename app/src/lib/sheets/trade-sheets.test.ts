// EZD-738 (AC-EZD-738-1; Q-0763; vault/build/assumptions/EZD-738.md Settled "Which sheets", "When the sheets exist and
// where listed"): the plumbing, mechanical and tile sheets join the permit set while the model has that trade's data.
// EZD-3075a: the numbers and titles are the new list (P-1 Plumbing plan, P-2 riser, M-1, M-2, A-5 Tile layout after
// A-4 Details, K-1 and K-2 with a cabinet, X-1 last; vault/build/assumptions/EZD-3075a.md).
import { describe, expect, it } from 'vitest';
import { parseStoredObject } from '@ezdraft/geometry';
import { sheetsForSet, withFloorSheets, type SheetFloor } from './sheet-set';
import { defaultViewports } from './viewport';
import {
  isEquipmentScheduleSheet,
  isRiserSheet,
  NO_TRADES,
  tradeFacts,
  tradeLayoutFloor,
  withTradeSheets,
} from './trade-sheets';
import {
  FLOOR2_ID,
  airHandler,
  allTrades,
  base,
  duct,
  floorTile,
  range,
  sink,
  supply,
  toilet,
  wallTile,
} from './trade-fixtures';

const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);
const ALL = { plumbing: true, mechanical: true, tile: true, cabinet: false };
const one: SheetFloor[] = [{ id: 'f1', name: 'Floor 1' }];
const two: SheetFloor[] = [...one, { id: FLOOR2_ID, name: 'Floor 2' }];

describe('EZD-738 fixtures', () => {
  it('every fixture object is a valid stored object', () => {
    for (const o of allTrades()) expect(parseStoredObject(o).ok, o.type).toBe(true);
  });
});

describe('tradeFacts', () => {
  it('a model with no trade data brings no trade sheets', () => {
    expect(tradeFacts([...base, range()])).toEqual(NO_TRADES);
  });

  it('a sink (plumbing locations) or a toilet (riser diagram) is plumbing', () => {
    expect(tradeFacts([...base, sink()]).plumbing).toBe(true);
    expect(tradeFacts([...base, toilet()]).plumbing).toBe(true);
  });

  it('a register, an air handler or a duct run is mechanical', () => {
    expect(tradeFacts([...base, supply()]).mechanical).toBe(true);
    expect(tradeFacts([...base, airHandler()]).mechanical).toBe(true);
    expect(tradeFacts([...base, duct()]).mechanical).toBe(true);
  });

  it('a floor or a wall tile layout is tile', () => {
    expect(tradeFacts([...base, floorTile()]).tile).toBe(true);
    expect(tradeFacts([...base, wallTile()]).tile).toBe(true);
  });

  it('the model with all three has all three (and no cabinet)', () => {
    expect(tradeFacts(allTrades())).toEqual(ALL);
  });
});

describe('withTradeSheets', () => {
  it('a one-floor project gets P-1, P-2, M-1, M-2 and A-5 (Q-0763), titled as Settled', () => {
    const sheets = withTradeSheets(withFloorSheets(sheetsForSet('permit', []), one), 'permit', ALL, one);
    expect(numbers(sheets)).toEqual([
      'A-0',
      'A-1',
      'A-2',
      'A-3',
      'A-4',
      'A-5',
      'D-1',
      'E-1',
      'E-2',
      'P-1',
      'P-2',
      'M-1',
      'M-2',
      'R-1',
      'X-1',
    ]);
    const by = new Map(sheets.map((s) => [s.number, s]));
    expect(by.get('P-1')).toMatchObject({ title: 'Plumbing plan', group: 'plumbing' });
    expect(by.get('P-2')).toMatchObject({ title: 'Riser diagram + fixture units', group: 'plumbing' });
    expect(by.get('M-1')).toMatchObject({ title: 'Mechanical', group: 'mechanical' });
    expect(by.get('M-2')).toMatchObject({ title: 'Equipment schedule', group: 'mechanical' });
    expect(by.get('A-5')).toMatchObject({ title: 'Tile layout', group: 'architectural' });
  });

  it('A-5 follows A-4 Details and comes before the kept RCP (A-6) when it is in the set', () => {
    const sheets = withTradeSheets(sheetsForSet('permit', ['rcp']), 'permit', { ...NO_TRADES, tile: true }, one);
    expect(numbers(sheets).slice(4, 8)).toEqual(['A-4', 'A-5', 'A-6', 'D-1']);
  });

  it('each trade joins on its own', () => {
    const p = withTradeSheets(sheetsForSet('permit', []), 'permit', { ...NO_TRADES, plumbing: true }, one);
    expect(numbers(p).filter((n) => /^[PM]-/.test(n))).toEqual(['P-1', 'P-2']);
    const m = withTradeSheets(sheetsForSet('permit', []), 'permit', { ...NO_TRADES, mechanical: true }, one);
    expect(numbers(m).filter((n) => /^[PM]-/.test(n))).toEqual(['M-1', 'M-2']);
    expect(numbers(m)).not.toContain('A-5');
  });

  it('each further floor adds a layout sheet and moves the riser and schedule after it (Q-0763)', () => {
    const sheets = withTradeSheets(withFloorSheets(sheetsForSet('permit', []), two), 'permit', ALL, two);
    const trade = sheets.filter((s) => /^[PM]-|^A-5/.test(s.number)).map((s) => [s.number, s.title]);
    expect(trade).toEqual([
      ['A-5', 'Tile layout'],
      ['A-5.1', 'Tile layout · Floor 2'],
      ['P-1', 'Plumbing plan'],
      ['P-2', 'Plumbing plan · Floor 2'],
      ['P-3', 'Riser diagram + fixture units'],
      ['M-1', 'Mechanical'],
      ['M-2', 'Mechanical · Floor 2'],
      ['M-3', 'Equipment schedule'],
    ]);
    expect(isRiserSheet('P-3', 2)).toBe(true);
    expect(isEquipmentScheduleSheet('M-3', 2)).toBe(true);
    expect(tradeLayoutFloor('P-2', 2)).toEqual({ trade: 'plumbing', floor: 1 });
    expect(tradeLayoutFloor('M-3', 2)).toBeNull();
  });

  it('the sheets leave with the last of the trade data, and applying twice changes nothing', () => {
    const once = withTradeSheets(sheetsForSet('permit', []), 'permit', ALL, two);
    expect(withTradeSheets(once, 'permit', ALL, two)).toEqual(once);
    expect(withTradeSheets(once, 'permit', NO_TRADES, two)).toEqual(sheetsForSet('permit', []));
    expect(withTradeSheets(once, 'permit', ALL, one)).toEqual(withTradeSheets(sheetsForSet('permit', []), 'permit', ALL, one));
  });

  it('the client set never holds them', () => {
    const client = sheetsForSet('client', []);
    expect(withTradeSheets(client, 'client', ALL, one)).toEqual(client);
  });
});

describe('default viewports', () => {
  it('P-1, M-1 and A-5 draw the proposed plan of the lowest floor at 1/4"; the riser and schedule sheets none', () => {
    for (const s of ['P-1', 'M-1', 'A-5'])
      expect(defaultViewports(s, one)).toEqual([
        { id: null, sheet: s, kind: 'plan', level: null, view: 'proposed', scale: '1/4' },
      ]);
    expect(defaultViewports('P-2', one)).toEqual([]);
    expect(defaultViewports('M-2', one)).toEqual([]);
  });

  it('a further floor\'s layout sheet draws its own floor', () => {
    expect(defaultViewports('P-2', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('M-2', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('A-5.1', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('P-3', two)).toEqual([]);
  });
});
